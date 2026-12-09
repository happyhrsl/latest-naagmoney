// ============================================================================
// AuthProvider — native port of the web AuthProvider
// ============================================================================
// Same contract: player profile from GET /api/auth/me, cached to
// storage('va_player_cache') so the app stays logged in offline; banned
// detection; account-switch cleanup; CSRF bootstrap; music gating.

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Linking, Platform } from 'react-native';
import { NetInfo } from '@/lib/netinfo';
import { apiFetch, apiJson, setCsrfToken, ensureCsrfToken } from '@/lib/api';
import { storage } from '@/lib/storage';
import { getSettings } from '@/lib/settings';
import { setMusicAllowed, stopMusicForAccountSwitch, initAudioMode } from '@/lib/audio';
import { consumeExchangeCode, getBootOAuthReturn } from '@/lib/oauth-return';
import { toast } from '@/components/ui';
import {
  clearCustomSkinCache,
  clearLocalCustomSkinState,
  generateCustomSegments,
  saveLocalCustomSkinState,
} from '@/lib/game/custom-skins';
import { loadLocalCustomSkinState } from '@/lib/game/custom-skins';

export interface PlayerProfile {
  id: string;
  userTag: string;
  name: string;
  email: string | null;
  country: string;
  region: string;
  avatar: string | null;
  role: 'player' | 'admin';

  bankedChips: number;
  totalEarned: number;
  totalLost: number;

  level: number;
  xp: number;
  lifetimeKills: number;
  lifetimeDeaths: number;
  lifetimeExtracts: number;
  bestStreak: number;
  biggestExtract: number;

  dailyStreak: number;
  lastDailyClaim: string | null;
  lastHourlyClaim: string | null;
  streakFreezes: number;
  referralCode: string | null;

  tickets: number;
  adFreeUntil: string | null;

  unlockedSkins: string[];
  currentSkin: string;
  currentTrail: string;
  currentDeath: string;
  currentFlag: string | null;
  currentBanner: string | null;
  currentBackground: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  customSkins?: any[];

  hasElitePass: boolean;
  passClaimedFree: number[];
  passClaimedElite: number[];
  passXp: number;
  passXpToday: number;
  passXpDate: string | null;

  clanTag: string | null;
  clanRank: string | null;

  securityPin: boolean;
  oauthProvider: string | null;

  instagram: string | null;
  youtube: string | null;
  twitch: string | null;
  instagramVerified: boolean;
  youtubeVerified: boolean;
  twitchVerified: boolean;

  banned?: boolean;
  banReason?: string | null;
  [key: string]: unknown;
}

interface MeResponse {
  player: PlayerProfile;
  takenOver?: boolean;
}

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

interface AuthContextValue {
  status: AuthStatus;
  player: PlayerProfile | null;
  banned: boolean;
  bannedReason: string | null;
  refresh: () => Promise<void>;
  login: (email: string, password: string, remember?: boolean) => Promise<{ confirmTakeover?: boolean }>;
  register: (input: RegisterInput) => Promise<void>;
  playAsGuest: (input: GuestInput) => Promise<void>;
  loginWithApple: (
    identityToken: string,
    userIdentifier: string,
    fullName?: { givenName?: string; familyName?: string },
  ) => Promise<void>;
  logout: () => Promise<void>;
  upgradeGuest: (email: string, password: string, name: string) => Promise<void>;
  setPlayer: (p: PlayerProfile) => void;
}

export interface RegisterInput {
  email: string;
  password: string;
  name: string;
  country: string;
  /** Optional 6-digit security PIN — forwarded verbatim in the
   *  /api/auth/register body (web RegisterForm sends it alongside the
   *  base fields; server hashes it, empty string = unset). */
  pin?: string;
  ageConfirmed: boolean;
  termsAccepted: boolean;
  referralCode?: string;
}

export interface GuestInput {
  country: string;
  ageConfirmed: boolean;
  termsAccepted: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const PLAYER_CACHE_KEY = 'va_player_cache';

/** Abort guard for the /me session refresh (RN fetch has no default timeout —
 *  a half-dead network would hang the boot loading screen for 60s+). */
const AUTH_TIMEOUT_MS = 8000;

/** Connectivity probe (NetInfo). "Offline" = no network interface OR an
 *  interface that is up but cannot actually reach the internet (dead wifi).
 *  Unknown reachability (null / probe failure) is treated as ONLINE — the
 *  normal networked boot then runs with the abort timeouts as a safety net. */
async function isOffline(): Promise<boolean> {
  try {
    const st = await NetInfo.fetch();
    return st.isConnected === false || st.isInternetReachable === false;
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [player, setPlayerState] = useState<PlayerProfile | null>(null);
  const [banned, setBanned] = useState(false);
  const [bannedReason, setBannedReason] = useState<string | null>(null);
  const playerRef = useRef<PlayerProfile | null>(null);

  const setPlayer = useCallback((p: PlayerProfile) => {
    playerRef.current = p;
    setPlayerState(p);
    storage.setItem(PLAYER_CACHE_KEY, JSON.stringify(p));
  }, []);

  // Account-switch cleanup — declared BEFORE refresh() because refresh's
  // SECOND-AUDIT FIX #14 calls it (and lists it in deps) mid-render.
  // FIX CROSS-ACCOUNT (web auth-provider.tsx:64-86 parity): when the logged-in
  // player identity changes (login/logout/account switch — any userTag
  // change), clear ALL stale state from the previous account so its skins
  // don't bleed into the new account's game ("I have admin's skin" bug).
  // The web clears these via the 'naagmoney:account-switch' event
  // (game-socket.ts:911-917) dispatched from its userTag effect; native calls
  // the same cleanups directly (runtime custom-skin cache + persisted local
  // custom-skin state from D7).
  const prevPlayerTagRef = useRef<string | null>(null);
  const cleanupOnAccountSwitch = useCallback(() => {
    clearCustomSkinCache();
    clearLocalCustomSkinState();
    stopMusicForAccountSwitch();
    storage.removeItem('venom_custom_skin_state');
  }, []);

  const refresh = useCallback(async () => {
    // TRANSIENT-FAILURE RETRY (user report: "after extraction funds are not
    // getting added in wallet"). The post-match wallet refresh fires at 4s/10s
    // after match end; when that single call hit the preview proxy's transient
    // 502 the banked chips never appeared until some later refresh. Retry real
    // 5xx server responses up to 3 attempts (1.2s apart, 8s abort timeout per
    // attempt); network-level failures (offline/dead wifi) fall through to the
    // cached session immediately — retrying them would only delay the lobby.
    // 401/403 fail fast — they are real auth states, never transient.
    for (let attempt = 0; ; attempt++) {
      try {
        const data = await apiJson<MeResponse>('/api/auth/me', { timeoutMs: AUTH_TIMEOUT_MS });
      // Web parity (auth-provider.tsx:104): the site answers a session-less
      // /me with HTTP 200 { player: null } — NOT 401. A null player must show
      // the login screen; never flip to signedIn without a profile (a fresh
      // install would otherwise hang on the shell forever).
      if (!data.player) {
        setPlayerState(null);
        playerRef.current = null;
        storage.removeItem(PLAYER_CACHE_KEY);
        setBanned(false);
        setBannedReason(null);
        setStatus('signedOut');
        return;
      }
      setPlayer(data.player);
      // SECOND-AUDIT FIX #14: run the account-switch cleanup BEFORE the skin
      // restore. The old order let refresh() restore the new account's skin
      // here, and THEN the userTag effect below (which fires after render)
      // wiped 'venom_custom_skin_state' as a "previous-account" leftover —
      // so after a guest→Google/FB/Apple upgrade the equipped Genetic-Lab
      // skin vanished until some later refresh. Cleanup first, restore second.
      if (playerRef.current && playerRef.current.userTag !== data.player.userTag) {
        cleanupOnAccountSwitch();
        prevPlayerTagRef.current = data.player.userTag;
      }
      // FIX: restore custom skin state from DB if it was cleared (web
      // auth-provider.tsx:110-129 parity) — after an account switch, logout
      // or fresh install the persisted 'venom_custom_skin_state' is gone;
      // rebuild it from the account's saved Genetic-Lab skins so the SELF
      // snake renders the equipped custom skin in-game (D7) and the state
      // carries this account's ownerTag (cross-account guard).
      const localSkin = loadLocalCustomSkinState();
      if (
        !localSkin &&
        data.player.currentSkin &&
        Array.isArray(data.player.customSkins) &&
        data.player.customSkins.length > 0
      ) {
        const skinEntry = data.player.customSkins.find(
          (sk: { id?: string }) => sk?.id === data.player.currentSkin,
        );
        if (skinEntry && Array.isArray(skinEntry.colors) && skinEntry.colors.length > 0) {
          const segments = generateCustomSegments(
            skinEntry.colors,
            typeof skinEntry.bodyStyle === 'string' ? skinEntry.bodyStyle : 'smooth',
            typeof skinEntry.taperStyle === 'string' ? skinEntry.taperStyle : 'natural',
            skinEntry.glow === true,
          );
          saveLocalCustomSkinState({
            useCustomSkin: true,
            currentSkin: data.player.currentSkin,
            customSkinSegments: segments,
            ownerTag: data.player.userTag,
          });
        }
      }
      setBanned(!!data.player.banned);
      setBannedReason(data.player.banReason ?? null);
      setStatus('signedIn');
      if (data.takenOver) {
        console.warn('[auth] session taken over on another device');
      }
      return; // success — no retry
      } catch (e) {
        const err = e as { status?: number; payload?: { error?: string } };
        if (err.status === 401) {
          setPlayerState(null);
          playerRef.current = null;
          storage.removeItem(PLAYER_CACHE_KEY);
          setStatus('signedOut');
          return; // real auth state — never retry
        }
        if (err.status === 403 && err.payload?.error === 'banned') {
          setBanned(true);
          setStatus('signedIn');
          return;
        }
        // Retry ONLY real server responses (transient proxy 502/5xx — the
        // original "wallet not updated" fix). Network-level failures (offline,
        // DNS, abort timeout) carry no status — retrying them just delays the
        // cached-session fallback, so fall through to it immediately.
        if (
          typeof err.status === 'number' &&
          err.status >= 500 &&
          attempt < 2
        ) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        // Offline / timeout / retries exhausted — keep the cached session
        // (offline resilience). NOTE: the boot path may have ALREADY
        // hydrated playerRef.current from the cache (it does that before
        // refresh() so an offline cold start paints instantly). The old
        // guard `!playerRef.current` made this fallback a no-op in exactly
        // that case — a dead network or a persistently 5xxing server left
        // the app stuck on the boot spinner forever ("Loading arena…").
        // If a profile is in hand (hydrated or previous success), flip to
        // signedIn; only a genuinely empty session drops to signedOut.
        if (playerRef.current) {
          setStatus('signedIn');
        } else {
          const cachedRaw = storage.getItem(PLAYER_CACHE_KEY);
          if (cachedRaw) {
            try {
              const cached = JSON.parse(cachedRaw) as PlayerProfile;
              playerRef.current = cached;
              setPlayerState(cached);
              setStatus('signedIn');
            } catch {
              setStatus('signedOut');
            }
          } else {
            setStatus('signedOut');
          }
        }
      }
    }
  }, [setPlayer, cleanupOnAccountSwitch]);

  // The userTag effect complements fix #14: it still catches identity
  // changes made OUTSIDE refresh() (e.g. sign-out paths that null the
  // player directly). refresh() itself now cleans up BEFORE restoring the
  // new account's skin, so this effect sees prevPlayerTagRef already
  // updated on that path and skips the double wipe.
  useEffect(() => {
    const currentTag = player?.userTag ?? null;
    if (prevPlayerTagRef.current !== null && prevPlayerTagRef.current !== currentTag) {
      cleanupOnAccountSwitch();
    }
    prevPlayerTagRef.current = currentTag;
  }, [player?.userTag, cleanupOnAccountSwitch]);

  // Fresh sign-in (login/guest/register/OAuth/Apple): the user lands on the
  // HOME (dashboard) tab, not the tab they were browsing in the previous
  // session. HomeScreen no longer restores va_main_tab on launch at all —
  // every open (fresh sign-in OR cold start of a cached session) shows the
  // HOME tab first (user requirement); va_main_tab writes remain for web
  // parity but are not read as the launch tab anymore.
  const resetToHomeTab = useCallback(() => {
    storage.setItem('va_main_tab', 'dashboard');
  }, []);

  // Boot: storage init → cached-session hydration → connectivity check →
  // offline: straight to the cached session | online: CSRF bootstrap + refresh
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await storage.init();
      await initAudioMode();
      // Hydrate the cached profile FIRST — an offline cold start paints the
      // lobby instantly from storage instead of waiting on network timeouts.
      const cachedRaw = storage.getItem(PLAYER_CACHE_KEY);
      let cached: PlayerProfile | null = null;
      if (cachedRaw) {
        try {
          cached = JSON.parse(cachedRaw) as PlayerProfile;
          playerRef.current = cached;
          setPlayerState(cached);
        } catch {
          /* ignore corrupt cache */
        }
      }
      // OFFLINE FAST PATH (user request: offline arenas playable without
      // internet when the user was logged in while online): with no
      // connectivity, skip the CSRF bootstrap + /me refresh entirely and
      // trust the cached session. The practice arenas + the offline bot
      // engine are fully local, so nothing else needs the network.
      if (await isOffline()) {
        if (cancelled) return;
        if (cached) {
          setBanned(!!cached.banned);
          setBannedReason(cached.banReason ?? null);
          setStatus('signedIn');
        } else {
          setStatus('signedOut');
        }
        setMusicAllowed(!!playerRef.current && getSettings().music);
        return;
      }
      await ensureCsrfToken();
      if (cancelled) return;
      // OAuth return (web same-tab flow): App.tsx's OAuthReturnGate is
      // redeeming the one-time exchange code and refreshes the session
      // itself. A boot refresh HERE would race it — the session cookie
      // arrives mid-flight, and a stale signedOut response could land AFTER
      // the gate's signedIn (flip-flopping the user back to the login
      // screen). The gate owns this boot; skip the refresh.
      if (getBootOAuthReturn()?.code) {
        return;
      }
      await refresh();
      if (cancelled) return;
      setMusicAllowed(!!playerRef.current && getSettings().music);
    })();
    return () => {
      cancelled = true;
    };
  }, [refresh]);

  // Back-online resync: an offline-booted (cached-session) user gets their
  // live profile/wallet refreshed as soon as connectivity returns. Only the
  // false→true TRANSITION triggers it (NetInfo fires once at subscribe).
  const lastOnlineRef = useRef<boolean | null>(null);
  useEffect(() => {
    const unsub = NetInfo.addEventListener((state) => {
      const online = state.isConnected === true && state.isInternetReachable !== false;
      const prev = lastOnlineRef.current;
      lastOnlineRef.current = online;
      if (online && prev === false && playerRef.current) {
        void (async () => {
          await ensureCsrfToken();
          await refresh();
        })();
      }
    });
    return () => unsub();
  }, [refresh]);

  // ── NATIVE OAuth deep-link return (naagmoney://oauth-exchange?code=…) ────
  // The in-app auth session (startOAuth → expo-web-browser) hands the
  // one-time exchange code back to the OS, which resumes the app here.
  // Consuming in the AuthProvider — not the login screen — means Google
  // sign-in completes no matter where the flow started: the login screen OR
  // the guest-upgrade banner inside the lobby. getInitialURL covers a cold
  // start via the deep link; addEventListener covers warm resumes. The
  // last-code guard stops a double redeem (Android can deliver the same URL
  // through BOTH channels) from toasting a false failure after the first
  // redeem already worked.
  const lastOauthCodeRef = useRef<string | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const handleUrl = (url: string) => {
      if (!url.startsWith('naagmoney://oauth-exchange')) return;
      let code = '';
      try {
        code = new URL(url).searchParams.get('code') ?? '';
      } catch {
        code = '';
      }
      if (!code || lastOauthCodeRef.current === code) return;
      lastOauthCodeRef.current = code;
      void (async () => {
        let ok = false;
        try {
          ok = await consumeExchangeCode(code);
        } catch {
          ok = false;
        }
        if (!ok) {
          toast.error('Google sign-in could not be completed. Please try again.');
        }
        await refresh();
        resetToHomeTab();
        setMusicAllowed(!!playerRef.current && getSettings().music);
      })();
    };
    void Linking.getInitialURL().then((u) => {
      if (u) handleUrl(u);
    });
    const sub = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => sub.remove();
  }, [refresh, resetToHomeTab]);

  const login = useCallback(
    async (email: string, password: string, remember = false) => {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        skipCsrf: true,
        body: JSON.stringify({ email, password, remember }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || `Login failed (${res.status})`);
      }
      if ((data as { confirmTakeover?: boolean }).confirmTakeover) {
        return { confirmTakeover: true };
      }
      await refresh();
      resetToHomeTab();
      setMusicAllowed(getSettings().music);
      return {};
    },
    [refresh, resetToHomeTab],
  );

  const loginForce = useCallback(
    async (email: string, password: string) => {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        skipCsrf: true,
        body: JSON.stringify({ email, password, remember: false, forceTakeover: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error || 'Login failed');
      }
      await refresh();
      resetToHomeTab();
      setMusicAllowed(getSettings().music);
    },
    [refresh, resetToHomeTab],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      await apiJson('/api/auth/register', {
        method: 'POST',
        skipCsrf: true,
        body: JSON.stringify(input),
      });
      await refresh();
      resetToHomeTab();
      setMusicAllowed(getSettings().music);
    },
    [refresh, resetToHomeTab],
  );

  const playAsGuest = useCallback(
    async (input: GuestInput) => {
      await apiJson('/api/auth/guest', {
        method: 'POST',
        skipCsrf: true,
        body: JSON.stringify(input),
      });
      await refresh();
      resetToHomeTab();
      setMusicAllowed(getSettings().music);
    },
    [refresh, resetToHomeTab],
  );

  const loginWithApple = useCallback(
    async (
      identityToken: string,
      userIdentifier: string,
      fullName?: { givenName?: string; familyName?: string },
    ) => {
      await apiJson('/api/auth/apple', {
        method: 'POST',
        skipCsrf: true,
        body: JSON.stringify({
          identityToken,
          userIdentifier,
          name: fullName?.givenName
            ? `${fullName.givenName} ${fullName.familyName ?? ''}`.trim()
            : undefined,
        }),
      });
      await refresh();
      resetToHomeTab();
      setMusicAllowed(getSettings().music);
    },
    [refresh, resetToHomeTab],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      /* best effort */
    }
    // USER REQUIREMENT — music CONTINUES across sign-out. The old order
    // closed BOTH music gates here, so the account-switch cleanup's sync
    // resolved to STOP and the login screen went silent (and the saved
    // position was deleted — the theme "started over" on the next start).
    // Now only the session gate closes; the override stays armed exactly
    // like the pre-sign-in screen, so the theme keeps playing from the
    // current position, and stopMusicForAccountSwitch (inside the cleanup)
    // only flushes the position — it no longer stops or resets anything.
    setMusicAllowed(false);
    cleanupOnAccountSwitch();
    setCsrfToken(null);
    await ensureCsrfToken();
    setPlayerState(null);
    playerRef.current = null;
    storage.removeItem(PLAYER_CACHE_KEY);
    setStatus('signedOut');
  }, [cleanupOnAccountSwitch]);

  const upgradeGuest = useCallback(
    async (email: string, password: string, name: string) => {
      await apiJson('/api/auth/upgrade', {
        method: 'POST',
        body: JSON.stringify({ email, password, name }),
      });
      await refresh();
    },
    [refresh],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      player,
      banned,
      bannedReason,
      refresh,
      login: async (email, password, remember) => {
        const r = await login(email, password, remember);
        if (r.confirmTakeover) return r;
        return {};
      },
      register,
      playAsGuest,
      loginWithApple,
      logout,
      upgradeGuest,
      setPlayer,
    }),
    [status, player, banned, bannedReason, refresh, login, register, playAsGuest, loginWithApple, logout, upgradeGuest, setPlayer],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

/** Force-takeover login (second device "Take over?" dialog). */
export function useForceLogin(): (email: string, password: string) => Promise<void> {
  return async (email, password) => {
    const res = await apiFetch('/api/auth/login', {
      method: 'POST',
      skipCsrf: true,
      body: JSON.stringify({ email, password, remember: false, forceTakeover: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error((data as { error?: string }).error || 'Login failed');
    }
  };
}
