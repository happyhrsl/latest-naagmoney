'use client';

/**
 * NaagMoney — main app shell (BUILD-7 — Mobile-First Scroll-Free).
 *
 * Mobile:  h-dvh locked viewport → slim header + content + bottom tab bar. Zero scroll.
 * Desktop: natural min-h-screen → full header + bento grid + footer. Can scroll.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Compass, Shield, User, Trophy, Gift, ShoppingBag, Coins,
  Sparkles, Users, ChevronLeft, Play, ListTodo, Award,
  LogOut, Film, BookOpen, Crown, Loader2, Sunrise, Star,
  MoreHorizontal, Swords, ShieldCheck, Ticket, Settings as SettingsIcon,
} from 'lucide-react';

import { useAuth } from '@/components/providers/auth-provider';
import { PASS_TIER_XP } from '@/lib/game-config';
// (Season Pass dashboard card — unclaimed counter below counts BOTH tracks)
import AuthGate from '@/components/auth/auth-gate';
import { LandingPage } from '@/components/landing/landing-page';
import { IntroVideo } from '@/components/intro/intro-video';
// Code-split the game canvas: lobby visitors should not download ~300KB of
// FIX OFFLINE: use static imports instead of dynamic() so the game code
// is bundled with the main page chunk. With dynamic(), Next.js lazy-loads
// the game component's JS only when the player clicks play — which fails
// when offline ("Failed to load chunk"). Static imports ensure the game
// code is available immediately, even with no internet.
import SnakeGame from '@/components/game/SnakeGame';
import OnlineSnakeGame from '@/components/game/OnlineSnakeGame';
import { useWakeLock } from '@/components/game/use-wake-lock';
import { ArenaSelector } from '@/components/panels/arena-selector';
import { CosmeticsShop } from '@/components/panels/cosmetics-shop';
import { PlayerProfilePanel } from '@/components/panels/player-profile';
import { Leaderboards } from '@/components/panels/leaderboards';
import { DailyRewards } from '@/components/panels/daily-rewards';
import { AdFree } from '@/components/panels/AdFree';
import { SocialPanel } from '@/components/panels/social-panel';
import { ClanSystem } from '@/components/panels/clan-system';
import { HallOfFame } from '@/components/panels/hall-of-fame';
import { Championships } from '@/components/panels/championships';
import { SeasonPass } from '@/components/panels/season-pass';
import { ClipShowcase } from '@/components/panels/clip-showcase';
import { AdminPanel } from '@/components/panels/admin-panel';
import { PlayerInspectorModal} from '@/components/panels/player-inspector-modal';
import { GameRulesModal } from '@/components/modals/game-rules-modal';
import { SettingsModal } from '@/components/modals/settings-modal';
import { JoinGateModal } from '@/components/modals/join-gate-modal';
import { BottomTabBar } from '@/components/layout/bottom-tab-bar';
import { ScrollTabStrip } from '@/components/layout/scroll-tab-strip';
import { MoreMenu } from '@/components/layout/more-menu';
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';

import { xpForLevel, getCosmeticById, type InspectedPlayer } from '@/lib/game-config';
import { getSettings } from '@/lib/settings';
import { DEFAULT_SKINS } from '@/lib/snake/atlas';
import { SKIN_PRESETS, resolveLegacySkinId } from '@/components/panels/cosmetics/cosmetics-types';
import { applyOrientation } from '@/lib/orientation';
import { initAudio, stopMusic, setMusicAllowed, setMusicOverride, syncMusic, preloadMusic } from '@/lib/audio';
import type { MatchResult } from '@/lib/types';

// Resolve the equipped skin's human-readable name from static registries
// (premium/pass cosmetics → free presets → built-in atlas defaults → lab DNA).
// NOTE: skin-registry.getSkinAsset() can't be used here — its default-skin map
// is only populated once GameCanvas registers it inside a live game.
function equippedSkinName(currentSkin: string | undefined): string {
  const id = resolveLegacySkinId(currentSkin || 'skin-viper-green');
  const preset = SKIN_PRESETS.find((p) => p.id === id);
  if (preset) return preset.name;
  const cosmetic = getCosmeticById(id);
  if (cosmetic) return cosmetic.name;
  const builtin = DEFAULT_SKINS.find((s) => s.id === id);
  if (builtin) return builtin.name;
  if (id === 'custom-lab-skin' || id.startsWith('custom-')) return 'Custom DNA';
  return 'Gallery Skin';
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TabId =
  | 'dashboard' | 'arena' | 'shop' | 'profile' | 'leaderboard'
  | 'championships' | 'halloffame' | 'clans' | 'seasonpass'
  | 'clips' | 'rewards' | 'store' | 'social' | 'admin';

interface Mission {
  id: string;
  type: 'daily' | 'weekly';
  title: string;
  description: string;
  reward: number;
  target: number;
  current: number;
  completed: boolean;
  claimed: boolean;
  periodStart: string;
}

interface TabDef {
  id: TabId;
  label: string;
  icon: typeof Compass;
  activeColor: string;
}

const TABS: TabDef[] = [
  { id: 'arena', label: 'Play', icon: Compass, activeColor: 'text-primary bg-primary/10 border-primary/30' },
  { id: 'store', label: 'Ad-Free', icon: ShieldCheck, activeColor: 'text-gold bg-gold/10 border-gold/30' },
  { id: 'profile', label: 'Agent Profile', icon: User, activeColor: 'text-orange-400 bg-orange-500/10 border-orange-500/30' },
  { id: 'shop', label: 'Skins and Lab', icon: ShoppingBag, activeColor: 'text-amber-400 bg-amber-500/10 border-amber-500/30' },
  { id: 'championships', label: 'Championships', icon: Crown, activeColor: 'text-amber-400 bg-amber-500/10 border-amber-500/30' },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy, activeColor: 'text-amber-400 bg-amber-500/10 border-amber-500/30' },
  { id: 'halloffame', label: 'Hall of Fame', icon: Award, activeColor: 'text-yellow-400 bg-yellow-500/10 border-yellow-500/30' },
  { id: 'clans', label: 'Syndicates', icon: Shield, activeColor: 'text-rose-400 bg-rose-500/10 border-rose-500/30' },
  { id: 'social', label: 'Friends & Search', icon: Users, activeColor: 'text-amber-300 bg-amber-400/10 border-amber-400/30' },
  { id: 'rewards', label: 'Claims', icon: Gift, activeColor: 'text-emerald-400 bg-emerald-600/10 border-emerald-500/30' },
  { id: 'seasonpass', label: 'Pass', icon: Sparkles, activeColor: 'text-pink-400 bg-pink-500/10 border-pink-500/30' },
  { id: 'clips', label: 'Highlights', icon: Film, activeColor: 'text-red-400 bg-red-600/10 border-red-500/30' },
  { id: 'admin', label: 'Admin', icon: Shield, activeColor: 'text-red-400 bg-red-600/10 border-red-500/30' },
];

const PANEL_TITLES: Record<string, string> = {
  arena: 'Play Arena', shop: 'Skins and Lab', profile: 'Agent Profile',
  leaderboard: 'Global Standings', championships: 'Championships',
  halloffame: 'Hall of Fame', clans: 'Syndicates', seasonpass: 'Season Pass',
  clips: 'Highlights', rewards: 'Daily Claims', store: 'Ad-Free Pass',
  social: 'Friends & Social', admin: 'Admin Panel',
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

// React-documented isomorphic layout-effect alias: on the client this is
// useLayoutEffect (runs right after hydration commits but BEFORE the browser
// paints — restored UI never flashes the wrong content); on the server it is
// useEffect (layout effects are not allowed during SSR/prerender).
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export default function Home() {
  const { player, loading, logout, refresh, setPlayer: setAuthPlayer } = useAuth();

  // HYDRATION SAFETY (root-cause fix for React error #418 — together with the
  // AuthProvider session-restore fix): the homepage HTML is STATICALLY
  // PRERENDERED — the server ALWAYS renders the logged-out LandingPage. Any
  // browser-only value (localStorage tab, cached session, PWA display-mode,
  // sessionStorage intro flags) read during the FIRST client render diverged
  // from that HTML for logged-in / installed-PWA visitors → hydration
  // mismatch → "Minified React error #418" → React threw away the server DOM
  // (which also broke Google auto-ads anchors → "no_div"). Logged-out
  // visitors never diverged, so clean/Incognito browsers never showed it.
  //
  // FIX: every browser-only flag below starts identical to the server render
  // and is synced in ONE post-hydration PRE-PAINT layout effect — layout
  // effects flush before the first paint, so logged-in users still land on
  // their dashboard/intro instantly with no visible flash.
  const [activeTab, setActiveTabState] = useState<TabId>('dashboard');
  const setActiveTab = (tab: TabId) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      localStorage.setItem('va_main_tab', tab);
    }
  };
  // FIX: reset panel scroll to top whenever the active tab changes — otherwise
  // switching tabs inherits the previous tab's scroll position ("opens from middle").
  const panelScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (panelScrollRef.current) panelScrollRef.current.scrollTop = 0;
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  }, [activeTab]);
  const [activeArenaId, setActiveArenaId] = useState<string | null>(null);
  const [gameMode, setGameMode] = useState<'online' | 'offline'>('offline');
  // Landing page → AuthGate gate. Logged-out visitors see the LandingPage
  // first (epic story + how-to-play + FAQ for AdSense). Clicking "Play Now"
  // sets showLogin=true → reveals the AuthGate (login/signup form).
  const [showLogin, setShowLogin] = useState(false);
  // Counter that increments on every logout. Used as a key for AuthGate so
  // it remounts on logout → re-reads the URL (which has skip_intro=1) →
  // showIntro=false → no intro video on logout. Without this, AuthGate keeps
  // its old showIntro state (true from the initial mount) → intro plays.
  const [authGateKey, setAuthGateKey] = useState(0);
  // Whether the app is running inside a Capacitor native wrapper (Android/iOS
  // app) or an installed PWA (standalone display-mode). Starts false (matching
  // the server render — hydration-safe) and is detected post-hydration,
  // pre-paint, in the combined layout effect below. useLayoutEffect is early
  // enough for the intro block to render correctly on the first paint.
  const [isNativeApp, setIsNativeApp] = useState(false);
  // PWA/App intro: plays ONLY on fresh app open (cold start), never on
  // login/logout transitions. Uses sessionStorage so it survives OAuth
  // redirects (Google login = full page reload) but clears when the PWA
  // is fully closed (new session = intro plays again on next open).
  const appJustLaunched = useRef(true);
  // If intro already played in this session (e.g., after OAuth redirect),
  // skip it. sessionStorage persists across page reloads in the same tab
  // but clears when the PWA/browser is closed. Hydration-safe: starts false
  // (matching the server render), synced in the combined layout effect below.
  const [introDone, setIntroDone] = useState(false);
  // WEB logged-in intro: plays ONCE per browser session for logged-in web
  // users (returning visitors with a session cookie, fresh browser session).
  // PWA uses the cold-start IntroVideo above (appJustLaunched) — this is
  // web-only. sessionStorage 'web_intro_played' is set by both this intro's
  // onComplete AND AuthGate's handleIntroEnd (so AuthGate intro → login
  // doesn't trigger a second logged-in intro).
  // Hydration-safe (starts false = server render; synced pre-paint below).
  const [showIntroForLoggedIn, setShowIntroForLoggedIn] = useState(false);
  // Hydration-safe cached-session probe for the loading-spinner gate below
  // (starts false = server render; synced pre-paint below).
  const [hasCachedPlayer, setHasCachedPlayer] = useState(false);

  // ONE post-hydration, PRE-PAINT sync of every browser-only flag. All of the
  // reads that used to live in useState initializers diverged from the
  // prerendered HTML for logged-in/PWA visitors (React #418) — see the
  // HYDRATION SAFETY comment above.
  useIsoLayoutEffect(() => {
    try {
      const savedTab = localStorage.getItem('va_main_tab') as TabId | null;
      if (savedTab) setActiveTabState(savedTab);
      setHasCachedPlayer(!!localStorage.getItem('va_player_cache'));
      if (sessionStorage.getItem('pwa_intro_played') === '1') setIntroDone(true);
      if (sessionStorage.getItem('web_intro_played') !== '1') setShowIntroForLoggedIn(true);
    } catch {
      // storage unavailable — defaults are all valid
    }
    // Native app / installed-PWA detection (Capacitor bridge + display-mode).
    try {
      const native =
        ('Capacitor' in window &&
          (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) ||
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.matchMedia('(display-mode: minimal-ui)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      if (native) setIsNativeApp(true);
    } catch {
      // detection unavailable — stays "web"
    }
  }, []);
  // Locked spec 2026-09-04: pre-join ad gate for ONLINE arenas (the only ad
  // surface in the game). gateArenaId set → modal overlays the lobby; commit
  // → start the online match (optionally via Virtual Ticket redemption).
  const [gateArenaId, setGateArenaId] = useState<string | null>(null);
  const [joinUseTicket, setJoinUseTicket] = useState(false);

  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [challengesLoading, setChallengesLoading] = useState(false);
  const [challengeStreak, setChallengeStreak] = useState(0);
  const [streakMultiplier, setStreakMultiplier] = useState(1);
  const [challengeTier, setChallengeTier] = useState('');
  const [lastResult, setLastResult] = useState<MatchResult | undefined>(undefined);
  const [inspectedPlayer, setInspectedPlayer] = useState<InspectedPlayer | null>(null);
  const [pendingFriendCount, setPendingFriendCount] = useState(0);
  const [pendingClanInviteCount, setPendingClanInviteCount] = useState(0);
  // Real global standing for the dashboard bento (was hardcoded "LEADERBOARD RANK: Tier 1")
  const [myRank, setMyRank] = useState<{ globalRank: number; totalGlobal: number } | null>(null);
  const [toastFn] = useState<(msg: string, type?: 'success' | 'error' | 'info') => void>(() => (msg: string, type?: 'success' | 'error' | 'info') => {
    if (type === 'error') toast.error(msg);
    else if (type === 'info') toast.info(msg);
    else toast.success(msg);
  });

  const handleInspectPlayer = useCallback((p: InspectedPlayer) => { setInspectedPlayer(p); }, []);

  const visibleTabs = useMemo(
    () => TABS.filter((t) => t.id !== 'admin' || player?.role === 'admin'),
    [player?.role],
  );

  // -----------------------------------------------------------------------
  // Handlers
  // -----------------------------------------------------------------------

  const fetchChallenges = useCallback(async () => {
    setChallengesLoading(true);
    try {
      const res = await fetch('/api/player/challenges');
      if (res.ok) {
        const data = await res.json();
        setMissions(data.challenges || []);
        setChallengeStreak(data.streak || 0);
        setStreakMultiplier(data.streakMultiplier || 1);
        setChallengeTier(data.tier || '');
      }
    } catch { /* non-critical */ } finally { setChallengesLoading(false); }
  }, []);

  const fetchPendingFriends = useCallback(async () => {
    try {
      const res = await fetch('/api/friends/list');
      if (res.ok) {
        const data = await res.json();
        setPendingFriendCount((data.pendingReceived ?? []).length);
      }
    } catch { /* non-critical */ }
  }, []);

  const fetchPendingClanInvites = useCallback(async () => {
    try {
      // Badge = my pending invites + (for Leaders/Co-Leaders) pending join requests to my clan
      const [invRes, reqRes] = await Promise.all([fetch('/api/clans/invites'), fetch('/api/clans/join-requests')]);
      let count = 0;
      if (invRes.ok) {
        const data = await invRes.json();
        count += data.count ?? 0;
      }
      if (reqRes.ok) {
        const data = await reqRes.json();
        count += (data.incoming ?? []).length;
      }
      setPendingClanInviteCount(count);
    } catch { /* non-critical */ }
  }, []);

  const fetchMyRank = useCallback(async () => {
    try {
      const res = await fetch('/api/leaderboard/my-rank', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setMyRank({ globalRank: data.globalRank, totalGlobal: data.totalGlobal });
      }
    } catch { /* non-critical — bento shows an em dash until it loads */ }
  }, []);

  useEffect(() => { if (player) void fetchChallenges(); }, [player, fetchChallenges]);
  useEffect(() => { if (player) void fetchPendingFriends(); }, [player, fetchPendingFriends]);
  useEffect(() => { if (player) void fetchPendingClanInvites(); }, [player, fetchPendingClanInvites]);
  useEffect(() => { if (player) void fetchMyRank(); }, [player, fetchMyRank]);

  // Footer + editorial content visibility history (do not regress):
  // - The `nm-hide-seo` body-class toggle that hid the homepage SEO section +
  //   the root footer from logged-in / in-game / loading users was REMOVED on
  //   2026-11-26 — it was cloaking (crawler saw content, real users did not)
  //   and the root cause of 5 consecutive AdSense "Low value content"
  //   rejections. Do NOT re-introduce any JS that hides .nm-root-footer
  //   from any audience.
  // - The homepage editorial section (.nm-home-seo) was DELETED for everyone
  //   on 2026-12-01 (see (home)/layout.tsx history note) — it cluttered the
  //   login form and game tabs. Deletion-for-everyone is not cloaking; the
  //   same info lives on /about + /blog, linked from the content-page footer
  //   and /sitemap.xml. Hiding it only from some users WOULD be cloaking.

  // VA-SETTINGS boot: apply the saved orientation (default portrait).
  // NOTE: initAudio() is NOT called here unconditionally — it registers
  // global click/touch listeners that start theme music on ANY interaction.
  // On the landing page (logged-out), that means clicking burst stars or
  // Play Now would start music. Wrong. initAudio() is now gated on `player`
  // (see the effect below) so it only runs after login.
  useEffect(() => {
    void applyOrientation(getSettings().orientation);
  }, []);

  // Pre-fetch theme music bytes on page boot (no AudioContext needed).
  // This runs in parallel with the intro video — by the time startMusic()
  // is called (after intro ends), the 2MB chunk is already in the byte
  // cache → only the ~200ms decode remains → music starts near-instantly
  // instead of after a 3-5s network delay.
  useEffect(() => {
    preloadMusic();
  }, []);

  // Arm the audio engine ONLY when the player is logged in.
  // This prevents theme music from starting on landing page clicks.
  useEffect(() => {
    if (!player) return;
    initAudio();
    setMusicAllowed(true);
    // Call syncMusic AFTER setMusicAllowed(true) so music starts immediately.
    // initAudio's subscribeSettings fires syncMusic too early (before
    // setMusicAllowed). This explicit call ensures music starts now.
    // On desktop Chrome, c.resume() works without gesture if user interacted
    // before (they clicked Google login). On mobile, may need a click —
    // but at least the state is correct so the first click starts music
    // immediately without restart.
    syncMusic();
  }, [player]);

  // Keep the screen awake after login (not just during gameplay). The user
  // is actively using the app — dashboard, shop, leaderboards, chat — the
  // screen should never sleep. Wake lock is acquired on first interaction
  // (mobile requires a user gesture) and stays on until logout.
  useWakeLock(!!player);

  // Sync web logged-in intro state when player changes. If the user just
  // logged in via AuthGate (which already played the intro and set
  // 'web_intro_played'), skip the logged-in intro to avoid a double play.
  // PWA is unaffected (uses appJustLaunched cold-start intro, not this).
  useEffect(() => {
    if (player && !isNativeApp && sessionStorage.getItem('web_intro_played') === '1') {
      setShowIntroForLoggedIn(false);
    }
  }, [player, isNativeApp]);

  // PWA ONLY: After logout, arm "click to play music" on the login page.
  // handleLogout calls stopMusic() + setMusicOverride(false). We do NOT
  // auto-set musicOverride=true (that would re-enable music immediately
  // after logout). Instead, we set it ONLY when the user actually clicks
  // the login page. This is done via a one-time pointerdown listener.
  // Web is unaffected (gated on isNativeApp).
  useEffect(() => {
    if (!isNativeApp) return;
    if (player) return; // only when logged out
    // One-time listener: set musicOverride=true on first click, then remove.
    // This arms syncMusic() to start music on that click (unlockAudio fires
    // on the same click → syncMusic → music starts). No auto-start.
    const onFirstClick = () => {
      setMusicOverride(true);
      document.removeEventListener('pointerdown', onFirstClick);
      document.removeEventListener('touchstart', onFirstClick);
      document.removeEventListener('mousedown', onFirstClick);
    };
    document.addEventListener('pointerdown', onFirstClick, { passive: true, once: true });
    document.addEventListener('touchstart', onFirstClick, { passive: true, once: true });
    document.addEventListener('mousedown', onFirstClick, { passive: true, once: true });
    return () => {
      document.removeEventListener('pointerdown', onFirstClick);
      document.removeEventListener('touchstart', onFirstClick);
      document.removeEventListener('mousedown', onFirstClick);
    };
  }, [player, isNativeApp]);

  // STRIP skip_intro from URL after Google OAuth success/error.
  // When a user logs out, handleLogout adds ?skip_intro=1 to the URL so
  // AuthGate skips its intro. If the user then logs in via Google, the
  // OAuth redirect lands on /?oauth=success&source=web — but in some
  // browsers the stale skip_intro=1 from the logout history chain leaks
  // into the redirect URL, suppressing the AuthGate intro for users who
  // logged out and came back. This effect strips skip_intro whenever
  // oauth or oauth_error is present, ensuring a clean URL post-OAuth.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('oauth') && !params.has('oauth_error')) return;
    if (!params.has('skip_intro')) return;
    params.delete('skip_intro');
    const qs = params.toString();
    const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, '', newUrl);
  }, []);

  // Listen for admin panel navigation requests
  useEffect(() => {
    function handleAdminNav(e: Event) {
      const tab = (e as CustomEvent).detail;
      if (tab && typeof tab === 'string') {
        setActiveTab(tab as TabId);
      }
    }
    window.addEventListener('admin:navigate', handleAdminNav);
    return () => window.removeEventListener('admin:navigate', handleAdminNav);
  }, []);

  // FIX U5: the death-screen "Profile" button dispatches venom:view-profile —
  // nothing listened for it, so the button silently dead-ended. Open the
  // player inspector (the modal fetches full data from public-profile by tag).
  useEffect(() => {
    function handleViewProfile(e: Event) {
      const detail = (e as CustomEvent).detail as { tag?: string; name?: string } | null;
      if (detail?.tag) {
        setInspectedPlayer({
          name: detail.name || detail.tag,
          userTag: detail.tag,
          country: '',
          flag: '',
          bankedChips: 0,
          level: 0,
        });
      }
    }
    window.addEventListener('venom:view-profile', handleViewProfile);
    return () => window.removeEventListener('venom:view-profile', handleViewProfile);
  }, []);

  // Auto-rejoin arena after "Play Again" (saved from death screen)
  useEffect(() => {
    if (!player) return;
    const rejoinArena = sessionStorage.getItem('venom:rejoin-arena');
    if (rejoinArena) {
      sessionStorage.removeItem('venom:rejoin-arena');
      // Play Again: show the ad gate so the player sees remaining ad timer
      // and can click "Join Arena" (or watch a new ad if the window expired).
      setGateArenaId(rejoinArena);
    }
  }, [player]);

  const handleExitGame = useCallback(
    (result?: MatchResult) => {
      setActiveArenaId(null);
      if (result) {
        setLastResult(result);
        if (result.outcome === 'extract') {
          toast.success(`🏆 Extracted ${result.chipsExtracted.toLocaleString()}c from ${result.arenaName}! +${result.xpGained} XP`);
        } else {
          toast.error(`💀 Eliminated in ${result.arenaName}. ${result.kills} kill(s) this match.`);
        }
      }
      void refresh();
      void fetchChallenges();
    },
    [refresh, fetchChallenges],
  );

  const handlePlayArena = useCallback(
    (arenaId: string, isOnline?: boolean) => {
      if (!player) return;
      if (isOnline) { setGateArenaId(arenaId); return; } // gate first — never mid-gameplay
      setActiveArenaId(arenaId);
      setGameMode('offline');
    },
    [player],
  );

  const handleLogout = useCallback(async () => {
    // CRITICAL: Do ALL cleanup BEFORE await logout().
    // logout() calls setPlayer(null) which triggers a React re-render.
    // If we do cleanup AFTER the await, React re-renders with player=null
    // but skip_intro not yet in URL + music still playing + authGateKey
    // not yet incremented → AuthGate mounts with showIntro=true → intro
    // video plays + music auto-starts. By doing cleanup FIRST, when
    // setPlayer(null) fires, everything is already clean.
    
    // 1. Stop audio FIRST (before player becomes null)
    setMusicAllowed(false);
    setMusicOverride(false);
    stopMusic();
    
    // 2. Set skip_intro in URL + CLEAR oauth params BEFORE player becomes null.
    // CRITICAL: AuthGate's showIntro ignores skip_intro if 'oauth' is in the URL
    // (v107 OAuth exception). After Google auth login, URL has ?oauth=success.
    // If we only add skip_intro (without clearing oauth), AuthGate sees oauth →
    // ignores skip_intro → shows intro. Must clear oauth/oauth_error/source too.
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('oauth');
      url.searchParams.delete('oauth_error');
      url.searchParams.delete('source');
      url.searchParams.set('skip_intro', '1');
      window.history.replaceState(null, '', url.toString());
    }
    
    // 3. Increment authGateKey BEFORE player becomes null
    setAuthGateKey(k => k + 1);
    
    // 4. Reset UI state
    setActiveTab('dashboard');
    setActiveArenaId(null);
    setShowLogin(false);
    
    // 5. NOW call logout() — setPlayer(null) triggers re-render with clean state
    await logout();
    
    toast.info('Secure session disconnected. 🔒');
  }, [logout]);

  // FIX CROSS-ACCOUNT: when the player switches accounts, clear the missions
  // state immediately so the old account's challenges don't show for 3 seconds.
  useEffect(() => {
    const handler = () => {
      setMissions([]);
      setChallengesLoading(true);
    };
    window.addEventListener('naagmoney:account-switch', handler);
    return () => window.removeEventListener('naagmoney:account-switch', handler);
  }, []);

  const claimMission = useCallback(
    async (mission: Mission) => {
      if (!mission.completed || mission.claimed) return;
      // OPTIMISTIC UI: mark as claimed INSTANTLY (button turns green immediately).
      // If the server fails, revert. This fixes the 3-second delay where the
      // button stayed unclaimed until the Tokyo DB round-trip completed.
      setMissions((prev) => prev.map((m) => (m.id === mission.id ? { ...m, claimed: true } : m)));
      try {
        const res = await fetch('/api/player/challenges', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ challengeId: mission.id }),
        });
        if (res.ok) {
          const claimData = await res.json();
          // FIX: clear notification — chips are SEPARATE from XP/Pass XP.
          // Old format "+25c +25xp +25xp" was misread as 75 chips.
          // New format explicitly labels each reward type.
          const chipMsg = `+${claimData.reward} chips`;
          const xpMsg = claimData.xpGained ? ` (+${claimData.xpGained} XP)` : '';
          const passMsg = claimData.passXpGained ? ` (+${claimData.passXpGained} Pass XP)` : '';
          const bonusMsg = claimData.bonusReward > 0 ? ` (includes ${claimData.bonusReward}c streak bonus ×${claimData.streakMultiplier})` : '';
          toast.success(`Challenge claimed: ${chipMsg}${xpMsg}${passMsg}${bonusMsg}!`);
          // FIX: update ONLY bankedChips instantly (authoritative from server response).
          // Don't manually add xp/level/totalEarned — let refresh() handle those.
          // This gives instant wallet feedback without double-counting.
          if (claimData.newBankedChips !== undefined && player) {
            setAuthPlayer({
              ...player,
              bankedChips: claimData.newBankedChips,
            });
          }
          void refresh();
          void fetchChallenges();
        } else {
          // Revert optimistic update on failure
          setMissions((prev) => prev.map((m) => (m.id === mission.id ? { ...m, claimed: false } : m)));
          const data = await res.json().catch(() => ({}));
          toast.error(data.error || 'Failed to claim reward.');
        }
      } catch {
        // Revert optimistic update on network error
        setMissions((prev) => prev.map((m) => (m.id === mission.id ? { ...m, claimed: false } : m)));
        toast.error('Network error while claiming reward.');
      }
    },
    [refresh, setAuthPlayer, player, fetchChallenges],
  );

  // -----------------------------------------------------------------------
  // Loading / Auth / Game-canvas gates
  // -----------------------------------------------------------------------

  // CRITICAL ADSENSE FIX (2026-11-26) + HYDRATION FIX (2026-11-28): Only show
  // the full-screen loading spinner when we are restoring a CACHED logged-in
  // session (va_player_cache exists in localStorage). For logged-out visitors
  // — including a human AdSense reviewer who just signed out and refreshed —
  // we must render the LandingPage IMMEDIATELY, never the bare loading
  // spinner.
  //
  // Before the AdSense fix: a logged-out refresh set loading=true (no cached
  // player) and returned the h-dvh loading spinner for 1-3 seconds while
  // /api/auth/me resolved against the Tokyo DB. The spinner covered the
  // editorial SEO section + footer rendered by (home)/layout.tsx, so a
  // reviewer saw a content-less dark screen → "Low value content" / "Ads on
  // screens without publisher content" rejection.
  //
  // Before the hydration fix: hasCachedPlayer was read DIRECTLY during render
  // (true on the client, false on the server) → hydration mismatch → React
  // #418. It is now state synced post-hydration, pre-paint (see the combined
  // layout effect above).
  //
  // Now: logged-out visitors skip straight to the LandingPage branch below.
  // The background /api/auth/me call still runs; if it discovers a valid
  // session cookie, player becomes non-null and the lobby renders. If it
  // returns 401 (the normal logged-out case), nothing changes — the
  // LandingPage is already correct.

  if (loading && hasCachedPlayer) {
    return (
      <div className="h-dvh flex flex-col items-center justify-center px-4 relative overflow-hidden"
        style={{ background: 'linear-gradient(180deg, #1a0f00 0%, #2a1a05 20%, #3d2710 40%, #2a1a05 60%, #1a0f00 80%, #0f0700 100%)' }}
      >
        <img
          src="/login-logo-transparent-sm.webp?v=10"
          alt="NaagMoney"
          className="h-16 md:h-24 w-auto mb-6 object-contain drop-shadow-[0_0_30px_rgba(255,210,74,0.5)]"
        />
        <div className="flex items-center gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-yellow-400" />
          <p className="text-sm text-amber-200">Loading…</p>
        </div>
      </div>
    );
  }

  // ===== PWA/APP INTRO LOGIC (clean rewrite) =====
  // Rules:
  // - PWA open (logged in): intro → dashboard
  // - PWA open (logged out): intro → login
  // - Login (from form): dashboard (NO intro)
  // - Logout: login (NO intro)
  // Intro plays ONLY when appJustLaunched is true (first render after cold start)
  // AND skip_intro is NOT in the URL (logout sets skip_intro=1).
  // After intro plays (or is skipped), appJustLaunched → false + introDone → true.
  // Login/logout transitions don't touch appJustLaunched → no intro.
  if (isNativeApp && appJustLaunched.current && !introDone &&
      !(typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('skip_intro'))) {
    return <IntroVideo onComplete={() => {
      appJustLaunched.current = false;
      sessionStorage.setItem('pwa_intro_played', '1');
      setIntroDone(true);
    }} />;
  }

  if (!player) {
    // PWA (logged out, intro already played): straight to AuthGate (login form, NO intro).
    if (isNativeApp) {
      if (typeof window !== 'undefined' && !new URLSearchParams(window.location.search).has('skip_intro')) {
        const url = new URL(window.location.href);
        url.searchParams.set('skip_intro', '1');
        window.history.replaceState(null, '', url.toString());
      }
      // NOTE: Do NOT call setMusicOverride(true) here on every render.
      // handleLogout already called stopMusic() + setMusicOverride(false).
      // If we re-enable musicOverride here, syncMusic() restarts music
      // immediately after logout — wrong. Music should only play when the
      // user clicks the login page (handled by unlockAudio → syncMusic).
      // We set musicOverride=true ONLY ONCE via useEffect below, so it
      // arms the "click to play music" behavior without auto-starting.
      return <AuthGate key={`pwa-${authGateKey}`} />;
    }
    // WEB (logged out): show landing page → Play Now → AuthGate.
    return showLogin
      ? <AuthGate key={`web-${authGateKey}`} />
      : <LandingPage onPlay={() => {
          // Clear skip_intro from URL so AuthGate shows the intro.
          // After logout, handleLogout adds skip_intro=1 to the URL. When the
          // user clicks Play Now, AuthGate mounts and reads the URL — if
          // skip_intro is still there, the intro is skipped. We want the intro
          // to play when the user clicks Play Now (their intent = "play the
          // game", which starts with the intro).
          if (typeof window !== 'undefined') {
            const params = new URLSearchParams(window.location.search);
            if (params.has('skip_intro')) {
              params.delete('skip_intro');
              const qs = params.toString();
              const newUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
              window.history.replaceState(null, '', newUrl);
            }
          }
          setShowLogin(true);
        }} />;
  }

  // LOGGED-IN PWA (intro already played above on fresh open): dashboard.
  // LOGGED-IN WEB: show intro video once per browser session, then dashboard.
  // (PWA already played its cold-start intro above; web gets it here.)
  if (!isNativeApp && player && showIntroForLoggedIn) {
    return <IntroVideo onComplete={() => {
      sessionStorage.setItem('web_intro_played', '1');
      setShowIntroForLoggedIn(false);
    }} />;
  }

  if (activeArenaId) {
    return (
      // T48 MOBILE-VIEWPORT FIX: never size the game shell with h-screen (100vh) —
      // 100vh is the LARGEST viewport (browser chrome hidden), so on iOS Safari the
      // bottom strip sits behind the address bar and on Android Chrome the bottom
      // ~56-90px (score/kills HUD, Boost/Extract buttons, joystick) is clipped
      // off-screen for the whole match (no scroll → the bar never auto-hides, and
      // the ResizeObserver on the game parent never refires). `h-dvh` tracks the
      // CURRENT visible viewport (dvh == vh on desktop → zero desktop change), so
      // when browser chrome appears/hides mid-match the existing ResizeObserver
      // chain auto-resizes canvas + input rect + canvas-HUD offsets. Old browsers
      // fall back to 100vh via the .h-dvh @supports rule in globals.css.
      <div className="fixed inset-0 h-dvh w-full overflow-hidden bg-slate-950">
        {gameMode === 'online' ? (
          <OnlineSnakeGame
            onExit={() => handleExitGame()}
            onPlayAgain={(arenaId) => {
              // Close the game, then open the ad gate for the same arena.
              setActiveArenaId(null);
              setGameMode('offline');
              setGateArenaId(arenaId);
            }}
            arenaId={activeArenaId}
            useTicket={joinUseTicket}
          />
        ) : (
          <SnakeGame
            onExit={() => handleExitGame()}
            arenaId={activeArenaId}
          />
        )}
      </div>
    );
  }

  // -----------------------------------------------------------------------
  // XP progress
  // -----------------------------------------------------------------------

  const xpThisLevel = xpForLevel(player.level);
  const xpNextLevel = xpForLevel(player.level + 1);
  const xpIntoLevel = Math.max(0, player.xp - xpThisLevel);
  const xpSpan = Math.max(1, xpNextLevel - xpThisLevel);
  const xpPercent = Math.min(100, Math.floor((xpIntoLevel / xpSpan) * 100));

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------

  return (
    // min-h-dvh on ALL viewports (was md:h-screen + md:overflow-hidden, which
    // locked the logged-in lobby to one screen on desktop and prevented
    // scrolling down to the editorial SEO section + footer rendered by
    // (home)/layout.tsx + root layout.tsx). Removed the desktop lock on
    // 2026-11-26 so AdSense reviewers + logged-in users can scroll past the
    // lobby to read "What is NaagMoney?", the FAQ, the Featured Game Guides
    // and the site footer. The header stays sticky (sticky top-0) and the
    // active gameplay canvas (returned earlier in this component) is a
    // separate fixed inset-0 full-screen branch, so this change does not
    // affect in-match gameplay.
    <div className="min-h-dvh flex flex-col bg-slate-950 text-slate-100 font-sans selection:bg-primary selection:text-primary-foreground">
      {/* ===================== HEADER ===================== */}
      <header className="sticky top-0 shrink-0 border-b border-slate-900 bg-slate-950/80 backdrop-blur-md z-40 pt-[env(safe-area-inset-top)]">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-1 px-2 h-auto py-1.5 md:px-3 lg:px-4 md:py-0 overflow-x-hidden">
          {/* Logo — compressible on mobile so the right controls never get pushed off-screen */}
          <button
            onClick={() => { setActiveTab('dashboard'); setMoreMenuOpen(false); }}
            className="va-header-logo-btn flex items-center gap-1.5 md:gap-2 px-2 py-1 md:px-2.5 md:py-1 rounded-xl cursor-pointer group select-none min-w-0 transition-transform active:scale-[0.98]"
            aria-label="Return to lobby dashboard"
          >
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-lg overflow-hidden flex items-center justify-center shadow-md shadow-gold-dark/40 border border-gold-dark/30 group-hover:scale-105 transition duration-200 shrink-0">
              <img src="/icons/icon-192.png?v=2" alt="NaagMoney" className="w-full h-full object-cover" />
            </div>
            <div className="text-left min-w-0 flex items-center">
              <img src="/dashboard-logo.jpeg?v=2" alt="NaagMoney" className="h-[34px] md:h-[42px] w-auto max-w-[180px] md:max-w-[260px] object-contain drop-shadow" />
            </div>
          </button>

          {/* Right controls — never shrink, so chips/tickets/3-dot menu always fit on screen */}
          <div className="flex items-center gap-0.5 md:gap-1.5 shrink-0">
            {/* Chips wallet */}
            <div className="bg-chips/10 border border-chips/20 px-1.5 py-0.5 md:px-2.5 md:py-1 rounded-lg flex items-center gap-1 shrink-0">
              <Coins className="w-3 h-3 md:w-3.5 md:h-3.5 text-chips animate-pulse" />
              <span className="text-[10px] md:text-xs font-bold font-mono text-chips tabular-nums">
                {player.bankedChips}
              </span>
            </div>

            {/* Ad-Free pass badge (only while active) */}
            {player.adFreeUntil && new Date(player.adFreeUntil) > new Date() && (
              <div
                className="bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 md:px-2 md:py-1 rounded-lg flex items-center gap-1"
                title={`Ad-Free Pass active until ${new Date(player.adFreeUntil).toLocaleString()}`}
              >
                <ShieldCheck className="w-3 h-3 md:w-3.5 md:h-3.5 text-emerald-400" />
                <span className="hidden sm:inline text-[11px] md:text-xs font-bold text-emerald-400">No Ads</span>
              </div>
            )}

            {/* Virtual Tickets (free Jade Corridor entries) — click for info */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="bg-reward/10 border border-reward/20 px-1.5 py-0.5 md:px-2 md:py-1 rounded-lg flex items-center gap-1 cursor-pointer hover:bg-reward/20 transition-colors shrink-0"
                  aria-label="Virtual Tickets info"
                >
                  <Ticket className="w-3 h-3 md:w-3.5 md:h-3.5 text-reward" />
                  <span className="text-[11px] md:text-xs font-bold font-mono text-reward tabular-nums">
                    {player.tickets ?? 0}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 bg-card border-border">
                <div className="px-3 py-2 border-b border-border mb-1">
                  <p className="text-xs font-bold text-gold flex items-center gap-1.5">
                    <Ticket className="w-3.5 h-3.5" /> Virtual Tickets
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                    Each ticket = one free entry to the <strong className="text-foreground">Jade Corridor</strong> arena (a 1,000-chip arena). No buyIn, no ad — straight in.
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-1.5 leading-relaxed">
                    Get more tickets with an Ad-Free Time Pass.
                  </p>
                </div>
                <DropdownMenuItem onClick={() => setActiveTab('store')} className="cursor-pointer focus:bg-primary/10">
                  <ShieldCheck className="w-4 h-4 mr-2 text-primary" />
                  <span className="text-[11px] font-bold">Go Ad-Free</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Desktop: Player badge + Rules + Sign Out */}
            <div className="hidden md:flex items-center gap-1.5">
              <div className="bg-slate-900/60 border border-slate-800/80 px-2 py-0.5 rounded-lg flex items-center gap-1.5 min-w-0">
                <div className={`h-6 rounded-md bg-slate-950 flex items-center justify-center border border-slate-800/80 text-xs shrink-0 shadow-inner ${player.avatar ? 'w-6 overflow-hidden' : 'min-w-6 px-1'}`}>
                  {player.avatar ? (
                    player.avatar.startsWith('data:') || player.avatar.startsWith('http') ? (
                      <img src={player.avatar} alt={player.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="select-none text-base">{player.avatar}</span>
                    )
                  ) : (
                    <span className="select-none text-[11px] font-mono font-bold text-slate-400">{player.level}</span>
                  )}
                </div>
                <div className="text-left leading-none min-w-0 max-w-[148px]">
                  <span className="text-[11px] text-slate-500 block uppercase font-semibold leading-none truncate">Challenger (Lvl {player.level})</span>
                  <span className="text-[11px] font-bold font-sans text-white block truncate" title={player.name}>{player.name}</span>
                </div>
              </div>
              <button onClick={() => setIsRulesOpen(true)} className="shrink-0 whitespace-nowrap bg-primary/15 hover:bg-primary text-primary hover:text-primary-foreground border border-primary/30 px-1.5 py-0.5 rounded-lg transition duration-200 cursor-pointer flex items-center gap-1 shadow" title="Official Guide, Rules & FAQ">
                <BookOpen className="w-3.5 h-3.5 text-primary" />
                <span className="text-[11px] font-bold font-sans">Rules &amp; Guide</span>
              </button>
              <button onClick={() => setIsSettingsOpen(true)} className="shrink-0 whitespace-nowrap bg-slate-900/60 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800/80 hover:border-slate-600 px-1.5 py-0.5 rounded-lg transition duration-200 cursor-pointer flex items-center gap-1 shadow" title="Audio, mobile options, support & legal">
                <SettingsIcon className="w-3.5 h-3.5 text-slate-400" />
                <span className="text-[11px] font-bold font-sans">Settings</span>
              </button>
              <button onClick={handleLogout} className="shrink-0 whitespace-nowrap bg-slate-900/60 hover:bg-red-950/40 hover:text-red-400 hover:border-red-500/20 border border-slate-800/80 px-1.5 py-0.5 rounded-lg transition duration-200 cursor-pointer flex items-center gap-1" title="Secure Logout">
                <LogOut className="w-3.5 h-3.5" />
                <span className="text-[11px] font-bold font-sans">Sign Out</span>
              </button>
            </div>

            {/* Mobile: 3-dot menu (Rules + Sign Out) */}
            <div className="md:hidden shrink-0">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="w-7 h-7 rounded-lg bg-slate-900/60 border border-slate-800/80 flex items-center justify-center cursor-pointer" aria-label="Menu">
                    <MoreHorizontal className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44 bg-slate-900 border-slate-800">
                  <div className="px-1.5 py-1 border-b border-slate-800 mb-0.5">
                    <p className="text-[11px] text-slate-500 font-mono">{player.name} · LVL {player.level}</p>
                  </div>
                  <DropdownMenuItem onClick={() => setIsRulesOpen(true)} className="cursor-pointer focus:bg-slate-800">
                    <BookOpen className="w-4 h-4 mr-2 text-primary" />
                    <span className="text-[11px]">Rules & Guide</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setIsSettingsOpen(true)} className="cursor-pointer focus:bg-slate-800">
                    <SettingsIcon className="w-4 h-4 mr-2 text-slate-400" />
                    <span className="text-[11px]">Settings</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator className="bg-slate-800" />
                  <DropdownMenuItem onClick={handleLogout} className="cursor-pointer focus:bg-red-950/40 text-red-400 focus:text-red-400">
                    <LogOut className="w-4 h-4 mr-2" />
                    <span className="text-[11px]">Sign Out</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </header>

      {/* ===================== MAIN ===================== */}
      <main className="flex-1 min-h-0 flex flex-col w-full max-w-7xl mx-auto md:px-3 lg:px-4 md:py-1">

        {/* ====== DASHBOARD TAB ====== */}
        {activeTab === 'dashboard' && (
          <>
            {/* ---- Mobile Dashboard (compact) ---- */}
            <div className="md:hidden flex flex-col flex-1 px-3 py-2.5 gap-2.5 va-fade-in">
              {/* Welcome + XP bar */}
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-gold to-bronze flex items-center justify-center border border-gold-dark/20 shrink-0 shadow-lg">
                  {player.avatar ? (
                    player.avatar.startsWith('data:') || player.avatar.startsWith('http') ? (
                      <img src={player.avatar} alt={player.name} className="w-full h-full object-cover rounded-xl" referrerPolicy="no-referrer" />
                    ) : (
                      <span className="select-none text-base">{player.avatar}</span>
                    )
                  ) : (
                    <Award className="w-5 h-5 text-white" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-950 dark:text-white truncate">{player.name}</span>
                    <span className="text-[10px] font-mono text-slate-700 dark:text-slate-400 font-bold shrink-0 ml-2">LVL {player.level}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                    <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-900 rounded-full overflow-hidden border border-slate-300 dark:border-slate-800">
                      <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${xpPercent}%` }} />
                    </div>
                    <span className="text-[9px] font-mono text-slate-700 dark:text-slate-400 font-bold shrink-0">{xpPercent}%</span>
                  </div>
                </div>
              </div>

              {/* Championship tagline — leads with the core loop + the prize */}
              <p className="text-[10px] text-slate-700 dark:text-slate-400 font-mono leading-snug">
                Buy in with chips · collect from fallen snakes · extract to bank. Highest banked chips wins the Global Championship.
              </p>

              {/* Quick stats row */}
              <div className="grid grid-cols-4 gap-2">
                <div className="bg-white dark:bg-slate-900/60 border border-amber-500/30 dark:border-slate-800/80 rounded-lg px-2 py-1.5 text-center shadow-sm">
                  <span className="text-[9px] text-slate-700 dark:text-slate-400 block uppercase font-bold">Streak</span>
                  <span className="text-xs font-bold text-amber-600 dark:text-amber-400 font-mono">{player.dailyStreak ?? 0}d</span>
                </div>
                <div className="bg-white dark:bg-slate-900/60 border border-amber-500/30 dark:border-slate-800/80 rounded-lg px-2 py-1.5 text-center shadow-sm">
                  <span className="text-[9px] text-slate-700 dark:text-slate-400 block uppercase font-bold">Matches</span>
                  <span className="text-xs font-bold text-slate-950 dark:text-white font-mono">{(player.lifetimeExtracts || 0) + (player.lifetimeDeaths || 0)}</span>
                </div>
                <div className="bg-white dark:bg-slate-900/60 border border-amber-500/30 dark:border-slate-800/80 rounded-lg px-2 py-1.5 text-center shadow-sm">
                  <span className="text-[9px] text-slate-700 dark:text-slate-400 block uppercase font-bold">Extracts</span>
                  <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 font-mono">{player.lifetimeExtracts || 0}</span>
                </div>
                <div className="bg-white dark:bg-slate-900/60 border border-amber-500/30 dark:border-slate-800/80 rounded-lg px-2 py-1.5 text-center shadow-sm">
                  <span className="text-[9px] text-slate-700 dark:text-slate-400 block uppercase font-bold">Best</span>
                  <span className="text-xs font-bold text-amber-600 dark:text-reward font-mono">{(player.biggestExtract || 0).toLocaleString()}</span>
                </div>
              </div>

              {/* Quick Play CTA */}
              <button
                onClick={() => setActiveTab('arena')}
                className="w-full py-2.5 rounded-xl bg-primary hover:bg-gold-bright text-primary-foreground font-sans font-bold text-xs flex items-center justify-center gap-2 transition duration-200 cursor-pointer shadow-lg shadow-gold-dark/40 border border-gold-dark active:scale-[0.98]"
              >
                <Swords className="w-4 h-4" /> CHOOSE YOUR ARENA
              </button>

              {/* Last match banner */}
              {lastResult && (
                <div className="px-3 py-2 rounded-lg border border-slate-800 bg-slate-950/80 flex items-center gap-2">
                  <span className="text-sm">{lastResult.outcome === 'extract' ? '🏆' : '💀'}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-bold text-white truncate">
                      {lastResult.outcome === 'extract' ? 'Extracted' : 'Eliminated'} · {lastResult.arenaName}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {lastResult.chipsExtracted.toLocaleString()}c · {lastResult.kills} kills · +{lastResult.xpGained} XP
                    </p>
                  </div>
                </div>
              )}

              {/* Challenges (fills remaining height) */}
              <DashboardChallenges
                missions={missions}
                challengesLoading={challengesLoading}
                challengeTier={challengeTier}
                challengeStreak={challengeStreak}
                streakMultiplier={streakMultiplier}
                claimMission={claimMission}
                compact
              />
            </div>

            {/* ---- Desktop Dashboard (bento grid, current layout) ---- */}
            <div className="hidden md:grid md:grid-cols-12 gap-2 items-start w-full va-fade-in">
              {/* LEFT COLUMN */}
              <div className="md:col-span-8 flex flex-col gap-1">
                {/* Hero banner */}
                <div className="p-1.5 rounded-xl bg-white dark:bg-gradient-to-r dark:from-slate-900 dark:to-bronze-dark/40 border border-amber-500/40 dark:border-gold/10 shadow-lg relative overflow-hidden flex items-center justify-between gap-2">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-gold/10 rounded-full blur-3xl pointer-events-none" />
                  <div className="flex items-center gap-2 relative">
                    <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-gold to-bronze flex items-center justify-center shadow-lg shadow-gold-dark/40 border border-gold-dark/20 shrink-0">
                      <Award className="w-3.5 h-3.5 text-white animate-pulse" />
                    </div>
                    <div>
                      <span className="text-[11px] text-amber-700 dark:text-gold font-mono font-black tracking-widest uppercase block">Championship HQ</span>
                      <h2 className="text-xs font-black text-slate-950 dark:text-white font-sans tracking-tight">WELCOME BACK, {player.name.toUpperCase()}</h2>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-[11px] font-mono font-bold text-slate-800 dark:text-slate-300">LVL {player.level}</span>
                        <div className="w-24 h-1.5 bg-slate-200 dark:bg-slate-950 rounded-full overflow-hidden border border-slate-300 dark:border-slate-800">
                          <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${xpPercent}%` }} />
                        </div>
                        <span className="text-[11px] font-mono font-bold text-slate-800 dark:text-slate-400">{xpIntoLevel.toLocaleString()} / {xpSpan.toLocaleString()} XP</span>
                      </div>
                    </div>
                  </div>
                  <button onClick={() => setActiveTab('arena')} className="px-3 py-1.5 rounded-lg bg-primary hover:bg-gold-bright text-slate-950 dark:text-primary-foreground font-sans font-black text-xs flex items-center gap-1.5 transition duration-200 cursor-pointer shadow-md border border-amber-600/40 shrink-0 justify-center">
                    <Play className="w-3.5 h-3.5 fill-current" /> CHOOSE YOUR ARENA
                  </button>
                </div>

                {/* Bento grid */}
                <div className="flex flex-col gap-0">
                  <span className="text-[11px] font-black text-slate-900 dark:text-slate-400 uppercase tracking-widest">Lobby Stations</span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1">
                    <BentoGate onClick={() => setActiveTab('arena')} icon={Compass} accent="indigo" badge="Battle Gate" title="Play Endless Arenas" desc="Buy in with chips, collect chips from defeated snakes, and extract alive to bank your winnings. Risk grows with every arena." footLeft="STAKES FROM: 10 chips" footRight="Enter" />
                    <BentoGate onClick={() => setActiveTab('shop')} icon={ShoppingBag} accent="purple" badge="Customize Lab" title="Identity Workshop & Shop" desc="Free preset skins, premium character-face skins, face cosmetics and arena backgrounds — or design your own repeating body-segment DNA in the Genetic Lab." footLeft={`EQUIPPED: ${equippedSkinName(player.currentSkin)}`} footRight="Modify" />
                    <BentoGate onClick={() => setActiveTab('profile')} icon={User} accent="blue" badge="My Record" title="Agent Profile" desc="Examine your records, high scores, total banked wealth, and change your operative callsign." footLeft={`HIGH SCORE: ${(player.biggestExtract || 0).toLocaleString()}`} footRight="Inspect" />
                    <BentoGate onClick={() => setActiveTab('leaderboard')} icon={Trophy} accent="amber" badge="Elite Standings" title="Global Standings" desc="Live global rankings by country and region. Compare your banked chip balance against the world's elite operators." footLeft={myRank ? `LEADERBOARD RANK: #${myRank.globalRank.toLocaleString()} / ${myRank.totalGlobal.toLocaleString()}` : 'LEADERBOARD RANK: —'} footRight="View" />
                    <BentoGate onClick={() => setActiveTab('rewards')} icon={Gift} accent="emerald" badge="Complimentary" title="Daily Free Claims" desc="Secure your complimentary login chips. Claim daily streaks and hourly micro-rewards!" footLeft={`STREAK: ${player.dailyStreak ?? 0} Days`} footRight="Claim" />
                    <BentoGate onClick={() => setActiveTab('store')} icon={ShieldCheck} accent="cyan" badge="No Ads" title="Ad-Free Pass & Tickets" desc="Remove every ad with a one-time Time Pass — every pass bundles free Jade Corridor entry tickets. Ads never interrupt gameplay." footLeft={`WALLET: ${player.bankedChips.toLocaleString()} c`} footRight="Go Ad-Free" />
                    <BentoGate onClick={() => setActiveTab('championships')} icon={Crown} accent="rose" badge="The Main Event" title="Championships" desc="Finish the year with the highest banked chips to win the Global Championship — virtual chip prizes and permanent recognition in the Hall of Fame." footLeft="JAN 1 — DEC 31" footRight="Compete" />
                    <BentoGate onClick={() => setActiveTab('halloffame')} icon={Award} accent="yellow" badge="Legends" title="Hall of Fame" desc="Permanent recognition for the greatest operators of all time — champions, record extracts, legendary runs." footLeft="LEGENDARY RANKINGS" footRight="View Legends" />
                    <div className="relative h-full">
                      <BentoGate onClick={() => setActiveTab('clans')} icon={Shield} accent="violet" badge="Team Ops" title="Syndicates" desc="Create or join a syndicate. Team up with allies, pool resources, and dominate arenas together." footLeft="CLAN WARFARE" footRight="Assemble" />
                      {pendingClanInviteCount > 0 && (
                        <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 rounded-full text-[8px] font-bold text-white flex items-center justify-center" title={`${pendingClanInviteCount} pending syndicate invite or join request${pendingClanInviteCount === 1 ? '' : 's'}`}>{pendingClanInviteCount}</span>
                      )}
                    </div>
                    <BentoGate onClick={() => setActiveTab('seasonpass')} icon={Sparkles} accent="pink" badge="Pass XP" title="Season Pass" desc="Earn Pass XP from matches (50% of match XP, daily cap). Unlock cosmetics and chip rewards across 20 tiers." footLeft={player ? (() => { const px = player.passXp ?? 0; const tiers = PASS_TIER_XP.filter(x => px >= x).length; const freeU = PASS_TIER_XP.filter((x, i) => px >= x && !(player.passClaimedFree ?? []).includes(i + 1)).length; const eliteU = player.hasElitePass ? PASS_TIER_XP.filter((x, i) => px >= x && !(player.passClaimedElite ?? []).includes(i + 1)).length : 0; const unclaimed = freeU + eliteU; return unclaimed > 0 ? `Tier ${tiers}/20 · ${unclaimed} to claim!` : `Tier ${tiers}/20`; })() : 'EARN XP'}
                    footRight="View Pass" />
                    <BentoGate onClick={() => setActiveTab('clips')} icon={Film} accent="red" badge="Clips" title="Highlights" desc="Watch and share your greatest moments. Auto-generated Match Cards, community video clips, upvotes, and the daily Top Play spotlight." footLeft="MATCH HIGHLIGHTS" footRight="Watch" />
                    <div className="relative h-full">
                      <BentoGate onClick={() => setActiveTab('social')} icon={Users} accent="violet" badge="Friends & Search" title="Friends & Global Player Search" desc="Search players by name or tag, send chip gifts, block players, and manage your friend network!" footLeft="SOCIAL HUB" footRight="Connect" />
                      {pendingFriendCount > 0 && (
                        <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 rounded-full text-[8px] font-bold text-white flex items-center justify-center">{pendingFriendCount}</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT COLUMN: Challenges (desktop) */}
              <div className="md:col-span-4 flex flex-col gap-1">
                <DashboardChallenges
                  missions={missions}
                  challengesLoading={challengesLoading}
                  challengeTier={challengeTier}
                  challengeStreak={challengeStreak}
                  streakMultiplier={streakMultiplier}
                  claimMission={claimMission}
                  lastResult={lastResult}
                />
              </div>
            </div>
          </>
        )}

        {/* ====== SUB-PAGE TAB ====== */}
        {activeTab !== 'dashboard' && (
          <div className="h-full min-h-0 flex flex-col va-fade-in">
            {/* Desktop: back button + tab strip (tabs wrap — all visible, no scrolling) */}
            <div className="hidden md:flex flex-col gap-1 bg-slate-900/40 border border-slate-800 rounded-2xl md:p-1.5 md:mb-1 shadow-md shrink-0">
              <div className="flex items-center gap-3">
                <button onClick={() => setActiveTab('dashboard')} className="md:px-2 md:py-0.5 px-3.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 md:text-[11px] text-xs font-bold text-slate-300 hover:text-white hover:bg-slate-900 transition-all cursor-pointer flex items-center gap-1.5 shadow">
                  <ChevronLeft className="w-4 h-4 text-primary" /> Lobby HQ
                </button>
                <div className="h-4 w-[1px] bg-slate-800" />
                <div className="md:text-[11px] text-[10px] text-slate-500 font-mono">STATION / {activeTab.toUpperCase()}</div>
              </div>
              <ScrollTabStrip
                tabs={visibleTabs.map((tab) => ({ id: tab.id, label: tab.label, icon: tab.icon, activeColor: tab.activeColor }))}
                activeTab={activeTab}
                onTabChange={(id) => setActiveTab(id as TabId)}
              />
            </div>

            {/* Mobile: compact panel header */}
            <div className="md:hidden shrink-0 flex items-center gap-2.5 px-3 py-2 border-b border-slate-800/80 bg-slate-950/50">
              <button onClick={() => setActiveTab('dashboard')} className="w-7 h-7 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center cursor-pointer hover:bg-slate-800 transition-colors">
                <ChevronLeft className="w-4 h-4 text-primary" />
              </button>
              <span className="text-xs font-bold text-white tracking-wide uppercase">{PANEL_TITLES[activeTab] || activeTab}</span>
            </div>

            {/* Panel content — scrollable on mobile and desktop */}
            <div ref={panelScrollRef} className="flex-1 min-h-0 overflow-y-auto va-scroll">
              {activeTab === 'arena' && <ArenaSelector onPlay={handlePlayArena} onToast={toastFn} />}
              {activeTab === 'shop' && <CosmeticsShop />}
              {activeTab === 'profile' && <PlayerProfilePanel />}
              {activeTab === 'leaderboard' && <Leaderboards onInspectPlayer={handleInspectPlayer} onToast={toastFn} />}
              {activeTab === 'championships' && <Championships onToast={toastFn} onInspectPlayer={handleInspectPlayer} />}
              {activeTab === 'halloffame' && <HallOfFame onInspectPlayer={handleInspectPlayer} onToast={toastFn} />}
              {activeTab === 'clans' && <ClanSystem onInspectPlayer={handleInspectPlayer} onToast={toastFn} />}
              {activeTab === 'seasonpass' && <SeasonPass onToast={toastFn} />}
              {activeTab === 'clips' && <ClipShowcase onInspectPlayer={handleInspectPlayer} onToast={toastFn} />}
              {activeTab === 'rewards' && <DailyRewards onToast={toastFn} />}
              {activeTab === 'store' && <AdFree onToast={toastFn} />}
              {activeTab === 'social' && <SocialPanel onToast={toastFn} onInspectPlayer={handleInspectPlayer} />}
              {activeTab === 'admin' && player?.role === 'admin' && <AdminPanel onToast={toastFn} />}
            </div>
          </div>
        )}
      </main>

      {/* ===================== FOOTER (desktop only) ===================== */}
      <footer className="hidden md:block shrink-0 border-t border-slate-900/60 bg-slate-950/40 py-1 mt-auto text-center text-[11px] text-slate-500">
        <p className="font-sans">&copy; 2026 NaagMoney. All Rights Reserved.</p>
      </footer>

      {/* ===================== BOTTOM TAB BAR (mobile only) ===================== */}
      <BottomTabBar
        activeTab={activeTab}
        onTabChange={(tab) => setActiveTab(tab as TabId)}
        onMoreOpen={() => setMoreMenuOpen(true)}
      />

      {/* ===================== MORE MENU OVERLAY ===================== */}
      <MoreMenu
        isOpen={moreMenuOpen}
        onClose={() => setMoreMenuOpen(false)}
        onSelectTab={(tab) => { setActiveTab(tab as TabId); setMoreMenuOpen(false); }}
        isAdmin={player.role === 'admin'}
        clanInviteCount={pendingClanInviteCount}
      />

      {/* ===================== MODALS ===================== */}
      <GameRulesModal isOpen={isRulesOpen} onClose={() => setIsRulesOpen(false)} />
      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />

      {gateArenaId && (
        <JoinGateModal
          arenaId={gateArenaId}
          onClose={() => setGateArenaId(null)}
          onJoin={(useTicket) => {
            setJoinUseTicket(useTicket);
            setGateArenaId(null);
            setActiveArenaId(gateArenaId);
            setGameMode('online');
          }}
          onGoAdFree={() => {
            setGateArenaId(null);
            setActiveTab('store');
          }}
        />
      )}
      {/* AdminGameTuning will be restored in Phase 7 */}
      <PlayerInspectorModal player={inspectedPlayer} onClose={() => setInspectedPlayer(null)} onToast={toastFn} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dashboard Challenges (shared between mobile & desktop)
// ---------------------------------------------------------------------------

function DashboardChallenges({
  missions, challengesLoading, challengeTier, challengeStreak, streakMultiplier, claimMission, lastResult, compact,
}: {
  missions: Mission[];
  challengesLoading: boolean;
  challengeTier: string;
  challengeStreak: number;
  streakMultiplier: number;
  claimMission: (m: Mission) => void;
  lastResult?: MatchResult;
  compact?: boolean;
}) {
  return (
    <section className={`${compact ? 'flex-1 flex flex-col' : 'bg-slate-900/60 border border-slate-800/80 rounded-lg p-1.5 shadow-lg flex flex-col gap-0.5'}`} aria-label="Tactical challenges">
      {/* Header */}
      <div className={`${compact ? 'shrink-0 flex items-center justify-between px-1' : 'flex items-center justify-between border-b border-slate-800 pb-1'}`}>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <ListTodo className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-primary animate-pulse`} />
          <span className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-bold text-white font-sans uppercase tracking-wider`}>Tactical Challenges</span>
          {challengeTier && (
            <span className={`${compact ? 'text-[9px] px-1 py-0' : 'text-[11px] px-1.5 py-0'} font-bold rounded font-sans uppercase ${
              challengeTier === 'elite' ? 'bg-red-500/15 border border-red-500/20 text-red-400' :
              challengeTier === 'veteran' ? 'bg-amber-500/15 border border-amber-500/20 text-amber-400' :
              challengeTier === 'operative' ? 'bg-info/15 border border-info/20 text-info' :
              'bg-emerald-500/15 border border-emerald-500/20 text-emerald-400'
            }`}>{challengeTier}</span>
          )}
        </div>
        {streakMultiplier > 1 ? (
          <span className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-mono text-amber-400 font-bold`}>🔥 {challengeStreak}d streak ×{streakMultiplier}</span>
        ) : (
          <Sparkles className={`${compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} text-primary`} />
        )}
      </div>

      {/* Content */}
      {challengesLoading && missions.length === 0 ? (
        <div className="flex items-center justify-center py-3">
          <Loader2 className="w-4 h-4 animate-spin text-primary" />
          <span className={`${compact ? 'text-[10px]' : 'text-[11px]'} text-slate-400 ml-2`}>Loading challenges…</span>
        </div>
      ) : missions.length === 0 ? (
        <div className="text-center py-3">
          <p className={`${compact ? 'text-[10px]' : 'text-[11px]'} text-slate-500 font-sans`}>No challenges available right now.</p>
        </div>
      ) : (
        <div className={`flex flex-col gap-2 ${compact ? 'flex-1' : 'flex flex-col gap-0'}`}>
          {/* Daily */}
          {(() => {
            const dailies = missions.filter((m) => m.type === 'daily');
            if (dailies.length === 0) return null;
            return (
              <div className="flex flex-col gap-0">
                {compact ? (
                  <div className="flex items-center gap-1.5">
                    <Sunrise className="w-2.5 h-2.5 text-amber-400" />
                    <span className="text-[10px] font-bold text-amber-400 font-sans uppercase tracking-widest">Daily ({dailies.length})</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 border-b border-slate-800/40">
                    <Sunrise className="w-3 h-3 text-amber-400" />
                    <span className="text-[11px] font-bold text-amber-400 font-sans uppercase tracking-widest">Daily ({dailies.length})</span>
                  </div>
                )}
                {dailies.map((m) => <ChallengeCard key={m.id} mission={m} onClaim={claimMission} row={!compact} />)}
              </div>
            );
          })()}

          {/* Weekly */}
          {(() => {
            const weeklies = missions.filter((m) => m.type === 'weekly');
            if (weeklies.length === 0) return null;
            return (
              <div className="flex flex-col gap-0">
                {compact ? (
                  <div className="flex items-center gap-1.5 border-t border-slate-800 pt-1.5 mt-0.5">
                    <Star className="w-2.5 h-2.5 text-gold" />
                    <span className="text-[10px] font-bold text-gold font-sans uppercase tracking-widest">Weekly ({weeklies.length})</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 border-t border-slate-800 pt-1">
                    <Star className="w-3 h-3 text-gold" />
                    <span className="text-[11px] font-bold text-gold font-sans uppercase tracking-widest">Weekly ({weeklies.length})</span>
                  </div>
                )}
                {weeklies.map((m) => <ChallengeCard key={m.id} mission={m} onClaim={claimMission} row={!compact} />)}
              </div>
            );
          })()}
        </div>
      )}

      {/* Last match (desktop only — mobile shows it above challenges) */}
      {!compact && lastResult && (
        <div className="mt-1 p-1.5 rounded-lg border border-slate-800 bg-slate-950/80">
          <span className="text-[11px] font-mono text-slate-500 uppercase tracking-widest">Last Match</span>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-sm">{lastResult.outcome === 'extract' ? '🏆' : '💀'}</span>
            <div className="text-[11px] text-slate-300 leading-tight">
              <p className="font-bold text-white">{lastResult.outcome === 'extract' ? 'Extracted' : 'Eliminated'} · {lastResult.arenaName}</p>
              <p className="text-[11px] text-slate-500">{lastResult.chipsExtracted.toLocaleString()}c · {lastResult.kills} kills · +{lastResult.xpGained} XP · {Math.floor(lastResult.durationSeconds)}s</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Challenge Card (shared)
// ---------------------------------------------------------------------------

function ChallengeCard({ mission, onClaim, row }: { mission: Mission; onClaim: (m: Mission) => void; row?: boolean }) {
  const percent = Math.min(100, Math.floor((mission.current / mission.target) * 100));
  const isWeekly = mission.type === 'weekly';
  const barClass = mission.claimed ? 'bg-emerald-600' :
    mission.completed ? 'bg-gradient-to-r from-emerald-400 to-teal-500' :
    isWeekly ? 'bg-gradient-to-r from-gold to-bronze' : 'bg-gradient-to-r from-amber-500 to-orange-500';
  const btnClass = mission.claimed ? 'bg-slate-900 text-slate-600 border border-slate-800 cursor-not-allowed' :
    mission.completed ? 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-slate-950 font-bold shadow shadow-emerald-950/20' :
    'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed';

  if (row) {
    return (
      <div className="py-0.5 border-b border-slate-800/40 last:border-b-0">
        <div className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${isWeekly ? 'bg-gold' : 'bg-amber-400'}`} />
          <span className="text-[11px] font-bold text-white shrink-0">{mission.title}</span>
          <span className="text-[11px] font-mono text-slate-500 shrink-0">{mission.current}/{mission.target} ({percent}%)</span>
          <div className="flex-1 h-1 bg-slate-900 rounded-full overflow-hidden border border-slate-800/60 min-w-[40px]">
            <div className={`h-full rounded-full transition-all duration-300 ${barClass}`} style={{ width: `${percent}%` }} />
          </div>
          <span className="text-[11px] font-mono font-bold text-emerald-400 shrink-0">+{mission.reward} CHIPS</span>
          <button
            onClick={() => void onClaim(mission)}
            disabled={!mission.completed || mission.claimed}
            className={`px-1.5 py-0 rounded-md text-[11px] font-sans font-bold transition-all cursor-pointer shrink-0 ${btnClass}`}
          >{mission.claimed ? 'Claimed ✓' : 'Claim'}</button>
        </div>
        <p className="text-[11px] text-slate-400 font-sans leading-tight pl-3">{mission.description}</p>
      </div>
    );
  }

  // MOBILE-SPACING-FIX: card form (row=false) is MOBILE-ONLY (compact mode).
  // Desktop uses the row form above. Shrunk padding/fonts/gaps for mobile.
  // No sm: prefix needed — this form is never rendered on desktop.
  return (
    <div className={`p-1.5 bg-slate-950/90 rounded-lg border ${isWeekly ? 'border-gold/20' : 'border-slate-800'} flex flex-col gap-1`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="text-[10px] font-bold text-white font-sans leading-snug">{mission.title}</h4>
          <p className="text-[10px] text-slate-400 font-sans mt-0.5 leading-normal">{mission.description}</p>
        </div>
      </div>
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
        <span>PROGRESS:</span>
        <span>{mission.current} / {mission.target} ({percent}%)</span>
      </div>
      <div className="w-full h-1 bg-slate-900 rounded-full overflow-hidden border border-slate-800/60">
        <div className={`h-full rounded-full transition-all duration-300 ${barClass}`} style={{ width: `${percent}%` }} />
      </div>
      <div className="flex justify-between items-center pt-1 border-t border-slate-900/40">
        <span className="text-[10px] font-mono font-bold text-emerald-400">+{mission.reward} CHIPS</span>
        <button
          onClick={() => void onClaim(mission)}
          disabled={!mission.completed || mission.claimed}
          className={`px-1.5 py-0.5 rounded-md text-[10px] font-sans font-bold transition-all cursor-pointer ${btnClass}`}
        >{mission.claimed ? 'Claimed ✓' : 'Claim'}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bento gate card (desktop dashboard only)
// ---------------------------------------------------------------------------

interface BentoGateProps {
  icon: typeof Compass;
  accent: 'indigo' | 'purple' | 'blue' | 'amber' | 'yellow' | 'emerald' | 'violet' | 'red' | 'cyan' | 'rose' | 'pink';
  badge: string;
  title: string;
  desc: string;
  footLeft: string;
  footRight: string;
  onClick: () => void;
  wide?: boolean;
}

const ACCENT_CLASSES: Record<BentoGateProps['accent'], { iconBg: string; badgeBg: string; borderHover: string; textHover: string; arrow: string }> = {
  indigo: { iconBg: 'bg-gold/10 border-gold/20 text-gold', badgeBg: 'bg-gold/15 border-gold/20 text-gold', borderHover: 'hover:border-gold/40', textHover: 'group-hover:text-gold', arrow: 'text-gold' },
  purple: { iconBg: 'bg-gold/10 border-gold/20 text-gold', badgeBg: 'bg-gold/15 border-gold/20 text-gold', borderHover: 'hover:border-gold/40', textHover: 'group-hover:text-gold', arrow: 'text-gold' },
  blue: { iconBg: 'bg-gold/10 border-gold/20 text-gold', badgeBg: 'bg-gold/15 border-gold/20 text-gold', borderHover: 'hover:border-gold/40', textHover: 'group-hover:text-gold', arrow: 'text-gold' },
  amber: { iconBg: 'bg-amber-500/10 border-amber-500/20 text-amber-400', badgeBg: 'bg-amber-500/15 border-amber-500/20 text-amber-400', borderHover: 'hover:border-amber-500/40', textHover: 'group-hover:text-amber-400', arrow: 'text-amber-400' },
  yellow: { iconBg: 'bg-yellow-500/10 border-yellow-500/20 text-yellow-400', badgeBg: 'bg-yellow-500/15 border-yellow-500/20 text-yellow-400', borderHover: 'hover:border-yellow-500/40', textHover: 'group-hover:text-yellow-400', arrow: 'text-yellow-400' },
  emerald: { iconBg: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400', badgeBg: 'bg-emerald-500/15 border-emerald-500/20 text-emerald-400', borderHover: 'hover:border-emerald-500/40', textHover: 'group-hover:text-emerald-400', arrow: 'text-emerald-400' },
  violet: { iconBg: 'bg-gold/10 border-gold/20 text-gold', badgeBg: 'bg-gold/15 border-gold/20 text-gold', borderHover: 'hover:border-gold/40', textHover: 'group-hover:text-gold', arrow: 'text-gold' },
  red: { iconBg: 'bg-red-500/10 border-red-500/20 text-red-400', badgeBg: 'bg-red-500/15 border-red-500/20 text-red-400', borderHover: 'hover:border-red-500/40', textHover: 'group-hover:text-red-400', arrow: 'text-red-400' },
  cyan: { iconBg: 'bg-gold-bright/10 border-gold-bright/20 text-gold-bright', badgeBg: 'bg-gold-bright/15 border-gold-bright/20 text-gold-bright', borderHover: 'hover:border-gold-bright/40', textHover: 'group-hover:text-gold-bright', arrow: 'text-gold-bright' },
  rose: { iconBg: 'bg-danger/10 border-danger/20 text-danger', badgeBg: 'bg-danger/15 border-danger/20 text-danger', borderHover: 'hover:border-danger/40', textHover: 'group-hover:text-danger', arrow: 'text-danger' },
  pink: { iconBg: 'bg-gold/10 border-gold/20 text-gold', badgeBg: 'bg-gold/15 border-gold/20 text-gold', borderHover: 'hover:border-gold/40', textHover: 'group-hover:text-gold', arrow: 'text-gold' },
};

function BentoGate({ icon: Icon, accent, badge, title, desc, footLeft, footRight, onClick, wide }: BentoGateProps) {
  const c = ACCENT_CLASSES[accent];
  return (
    <button onClick={onClick} className={`h-full p-1 bg-slate-900/60 hover:bg-slate-900 border border-slate-800/80 ${c.borderHover} rounded-lg cursor-pointer transition-all duration-300 group shadow-sm flex flex-col justify-between text-left`}>
      <div className="flex items-start justify-between">
        <div className={`w-5 h-5 rounded ${c.iconBg} border flex items-center justify-center group-hover:scale-110 transition-transform`}>
          <Icon className="w-3 h-3" />
        </div>
        <span className={`text-[10px] px-1 py-0 ${c.badgeBg} border font-bold font-sans rounded-full uppercase`}>{badge}</span>
      </div>
      <div>
        <h3 className={`text-[10px] font-bold text-white ${c.textHover} transition-colors`}>{title}</h3>
        <p className="text-[10px] text-slate-400 font-sans leading-tight">{desc}</p>
      </div>
      <div className="text-[10px] font-mono text-slate-500 border-t border-slate-800/40 pt-0.5 flex justify-between">
        <span className="pr-2">{footLeft}</span>
        <span className={`${c.arrow} group-hover:translate-x-1 transition-transform shrink-0`}>{footRight} →</span>
      </div>
    </button>
  );
}
