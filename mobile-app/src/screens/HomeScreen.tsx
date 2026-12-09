// ============================================================================
// HomeScreen.tsx — app shell (web (home)/page.tsx mobile layout port)
// ============================================================================
// Structure mirrors the website's phone layout:
//   • Sticky dark header with border-b (page.tsx:746-878): logo image, chips
//     pill (RAW number with thousands separators — the web shows raw, never
//     abbreviated), Ad-Free badge while active, Virtual Tickets pill with a
//     tap-for-info popover, 3-dot menu ({name} · LVL + Rules/Settings/Sign
//     Out). The native-only always-on "Rules & Guide" pill is gone.
//   • Dashboard tab → DashboardPanel (web mobile composition).
//   • Sub-pages → gold back-chevron + uppercase station title header
//     (page.tsx:1069-1075) above a scrollable panel area.
//   • Bottom tab bar + "All Stations" MoreMenu (bottom-tab-bar.tsx /
//     more-menu.tsx parity), va-fade-in tab transitions, sonner-style toasts.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Modal,
  Animated,
  Easing,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/state/AuthProvider';
import { theme, MONO, useThemeVersion, useStyles, getThemeMode, syncThemeFromSettings, toast, ToastHost } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { BootLoading } from '@/components/BootLoading';
import { apiJson } from '@/lib/api';
import { storage } from '@/lib/storage';
import { GameScreen } from '@/game/GameScreen';
import { OfflineGameScreen } from '@/game/OfflineGameScreen';
import { JoinGateModal } from '@/components/modals/JoinGateModal';
import { PublicDossierModal } from '@/components/modals/PublicDossierModal';
import { RulesModal } from '@/components/modals/RulesModal';
import { haptic } from '@/lib/haptics';
import { unlockAudio } from '@/lib/audio';
import {
  CoinsIcon,
  ShieldCheckIcon,
  TicketIcon,
  MoreHorizontalIcon,
  BookOpenIcon,
  SettingsIcon,
  LogOutIcon,
} from '@/lib/icons';
import { BottomTabBar } from '@/components/shell/BottomTabBar';
import { MoreMenu } from '@/components/shell/MoreMenu';
import { PanelHeader, PANEL_TITLES } from '@/components/shell/PanelHeader';
import { BloomBackdrop } from '@/components/shell/BloomBackdrop';

// Panels
import { ArenaSelector } from '@/components/panels/ArenaSelector';
import { Leaderboards } from '@/components/panels/Leaderboards';
import { DailyRewards } from '@/components/panels/DailyRewards';
import { AdFreePanel } from '@/components/panels/AdFreePanel';
import { ProfilePanel } from '@/components/panels/ProfilePanel';
import { ClansPanel } from '@/components/panels/ClansPanel';
import { SocialPanel } from '@/components/panels/SocialPanel';
import { SeasonPassPanel } from '@/components/panels/SeasonPassPanel';
import { ChampionshipsPanel } from '@/components/panels/ChampionshipsPanel';
import { HallOfFamePanel } from '@/components/panels/HallOfFamePanel';
import { ClipsPanel } from '@/components/panels/ClipsPanel';
import { AdminPanel } from '@/components/panels/AdminPanel';
import { ShopPanel } from '@/components/panels/ShopPanel';
import { SettingsModal } from '@/components/modals/SettingsModal';
import { DashboardPanel, type LastMatchResult } from '@/components/panels/DashboardPanel';

export type TabId =
  | 'dashboard'
  | 'arena'
  | 'shop'
  | 'profile'
  | 'leaderboard'
  | 'championships'
  | 'halloffame'
  | 'clans'
  | 'seasonpass'
  | 'clips'
  | 'rewards'
  | 'store'
  | 'social'
  | 'admin';

export function HomeScreen() {
  const styles = useStyles(makeStyles); // theme-reactive stylesheet (rebuilt on light/dark flips)
  const { player, logout, refresh } = useAuth();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isAdmin = player?.role === 'admin';
  // Light-mode chrome extras (live-DOM verified 2026-11-24): the web logo
  // button gets a dark navy tile + amber border ONLY in light mode
  // (globals.css html.light .va-header-logo-btn), and the header gains a
  // warm drop shadow (0 2px 10px rgba(180,83,9,0.10)).
  const isLight = getThemeMode() === 'light';
  // Re-render on dark/light switches (theme tokens mutate in place).
  useThemeVersion();
  // Persisted Light theme survives restarts — re-sync once AsyncStorage warm.
  useEffect(() => {
    syncThemeFromSettings();
  }, []);

  // WEB ONLY, best-effort: warm the Skia CanvasKit wasm (7.8MB) in the
  // browser cache while the user browses the lobby. Without this, the FIRST
  // game join stalls on the wasm download (the biggest chunk of the "game
  // takes forever to load" report on the web preview). On native (APK/IPA)
  // Skia is compiled in — this effect is a no-op there. Both candidate URLs
  // are probed (preview export root vs site root); misses resolve silently.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const warm = (url: string) => {
      void fetch(url, { cache: 'force-cache' }).catch(() => undefined);
    };
    const idle = setTimeout(() => {
      warm('/native-preview/canvaskit/canvaskit.wasm');
      warm('/canvaskit/canvaskit.wasm');
    }, 2500);
    return () => clearTimeout(idle);
  }, []);

  // USER REQUIREMENT: the app ALWAYS opens on the HOME (dashboard) tab —
  // never on the tab the user was browsing before (the old saved-tab
  // restore). va_main_tab is still written for parity but is no longer
  // read as the launch tab; within a session the user browses freely.
  const [tab, setTab] = useState<TabId>('dashboard');
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Web parity: header 3-dot menu → Rules & Guide / Settings / Sign Out.
  const [rulesOpen, setRulesOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [ticketsInfoOpen, setTicketsInfoOpen] = useState(false);
  // Web parity: activeArenaId + gameMode ('online' | 'offline') — practice
  // arenas run the LOCAL bot engine, online tiers are gated then networked.
  const [activeArena, setActiveArena] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<'online' | 'offline'>('online');
  const [gateArenaId, setGateArenaId] = useState<string | null>(null);
  const [joinUseTicket, setJoinUseTicket] = useState(false);
  // Web page.tsx:240 lastResult parity — the finished online match feeds the
  // dashboard's 🏆/💀 "last match" banner + the exit toast. Web keeps it in
  // plain useState (lost on reload — NOT persisted), so we do too.
  const [lastResult, setLastResult] = useState<LastMatchResult | undefined>(undefined);
  // Player dossier (web page.tsx handleInspectPlayer parity).
  const [inspectTag, setInspectTag] = useState<string | null>(null);
  const handleInspectPlayer = useCallback((tag: string) => setInspectTag(tag), []);

  /** Web notify(msg, tone, onToast) parity — routes panel notices to the
   *  sonner-style toast host. Matches the panels' ToastFn signature. */
  const handlePanelToast = useCallback((msg: string, tone?: 'success' | 'error' | 'info') => {
    if (tone === 'success') toast.success(msg);
    else if (tone === 'error') toast.error(msg);
    else toast.info(msg);
  }, []);

  // MoreMenu rose badge — the web shell (page.tsx) owns this fetch and feeds
  // it to MoreMenu as clanInviteCount (invites +, for leaders, join requests).
  const [clanInviteCount, setClanInviteCount] = useState(0);
  useEffect(() => {
    if (!player) return;
    let cancelled = false;
    (async () => {
      try {
        const [invData, reqData] = await Promise.all([
          apiJson<Record<string, unknown>>('/api/clans/invites'),
          apiJson<Record<string, unknown>>('/api/clans/join-requests'),
        ]);
        if (cancelled) return;
        let count = 0;
        if (typeof invData['count'] === 'number') count += invData['count'];
        const incoming = reqData['incoming'];
        if (Array.isArray(incoming)) count += incoming.length;
        setClanInviteCount(count);
      } catch {
        /* non-critical (web parity) */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [player]);

  // va-fade-in parity (globals.css:820-824): 0.35s ease-out fade + 6px rise
  // on every tab/panel switch — the web's exact timing, not a faster approx.
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    fade.setValue(0);
    Animated.timing(fade, {
      toValue: 1,
      duration: 350,
      easing: Easing.bezier(0, 0, 0.58, 1), // exact CSS ease-out curve
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  }, [fade, tab]);

  // Coins icon pulse (web "animate-pulse" on the header chips coin).
  const coinPulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(coinPulse, { toValue: 0.5, duration: 1000, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(coinPulse, { toValue: 1, duration: 1000, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [coinPulse]);

  const setTabPersist = useCallback(
    (t: string) => {
      // Arm the audio context on the first user gesture (web arms audio on any
      // interaction; without this the lobby music can never start on native).
      unlockAudio();
      setTab(t as TabId);
      storage.setItem('va_main_tab', t);
      haptic('tickOn');
      setMoreOpen(false);
    },
    [],
  );

  const goDashboard = useCallback(() => setTabPersist('dashboard'), [setTabPersist]);

  // Admin tab is admin-only: if the persisted tab is 'admin' but the loaded
  // session's role isn't admin, fall back to the dashboard (web hides the
  // entry entirely for non-admins — MoreMenu + tab strip).
  useEffect(() => {
    if (tab === 'admin' && player !== null && player.role !== 'admin') {
      setTab('dashboard');
      storage.setItem('va_main_tab', 'dashboard');
    }
  }, [tab, player]);

  // In-game: fullscreen match (online = networked, offline = local bots)
  if (activeArena) {
    if (activeMode === 'offline') {
      return (
        <OfflineGameScreen
          arenaId={activeArena}
          onExit={() => {
            setActiveArena(null);
            void refresh();
          }}
        />
      );
    }
    return (
      <GameScreen
        arenaId={activeArena}
        useTicket={joinUseTicket}
        // Web handleExitGame(result?) parity (page.tsx:474-489): the game hands
        // back the finished match's result when it actually ENDED — HomeScreen
        // stores it (dashboard 🏆/💀 last-match banner) + fires the exact web
        // toast copy. Mid-match exits (disconnect/banned/back) pass undefined.
        onExit={(result) => {
          setActiveArena(null);
          if (result) {
            setLastResult(result);
            if (result.outcome === 'extract') {
              toast.success(`🏆 Extracted ${result.chipsExtracted.toLocaleString()}c from ${result.arenaName}! +${result.xpGained} XP`);
            } else {
              toast.error(`💀 Eliminated in ${result.arenaName}. ${result.kills} kill(s) this match.`);
            }
          }
          void refresh();
        }}
        // Web parity: death does NOT unmount the game — GameScreen keeps
        // rendering its own death/extract result screens over the arena.
        // HomeScreen only refreshes the wallet (post-match chip delta).
        onDeath={() => {
          void refresh();
        }}
        onPlayAgain={() => {
          // Web parity: close the game, then open the ad gate for the SAME arena
          setActiveArena(null);
          setGateArenaId(activeArena);
        }}
      />
    );
  }

  // Web header parity (page.tsx:768): raw number, no thousands separators.
  const chips = String(player?.bankedChips ?? 0);
  const tickets = player?.tickets ?? 0;
  const adFreeMs = player?.adFreeUntil ? Date.parse(player.adFreeUntil) : NaN;
  const adFreeActive = Number.isFinite(adFreeMs) && adFreeMs > Date.now();

  return (
    <View style={[styles.fill, { backgroundColor: theme.background }]}>
      {/* Ambient body blooms (globals.css:783-784 dark / 174-175 light) —
          the "premium, not flat-dark" gold + bronze radial gradients that
          sit behind ALL lobby content on the website. First child so the
          translucent header/tab-bar chrome picks them up like the web's
          background-attachment:fixed under backdrop-blur. */}
      <BloomBackdrop />

      {/* ── HEADER (web page.tsx:746-878) — chrome re-skins in light mode.
          LIGHT shadow 0 2px 10px rgba(180,83,9,0.10) — html.light header. ── */}
      <View
        style={[
          styles.header,
          isLight && styles.headerShadowLight,
          {
            paddingTop: insets.top + (isLight ? 6 : 5), // dark 55px / light 57px (claims audit 2026-11-25: light panel top 102)
            paddingBottom: isLight ? 6 : 5,
            backgroundColor: theme.headerBg,
            borderBottomWidth: 1,
            borderBottomColor: theme.headerBorder,
          },
        ]}
      >
        <View style={styles.headerInner}>
          {/* Logo — icon tile + dashboard wordmark (web w-8 h-8 + h-[34px]).
              LIGHT mode: web paints the whole button as a dark navy badge
              (linear-gradient(135deg,#0b0f19,#030712) + border amber/45 +
              shadow) — html.light .va-header-logo-btn. Dark: transparent. */}
          <Pressable
            onPress={goDashboard}
            style={({ pressed }) => [styles.logoBtn, isLight && styles.logoBtnLight, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Return to lobby dashboard"
          >
            {isLight ? (
              <LinearGradient
                colors={['#0B0F19', '#030712']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
                pointerEvents="none"
              />
            ) : null}
            <View style={[styles.logoIcon, isLight && styles.logoIconLight]}>
              {/* Web header tile is public/icons/icon-192.png (crowned cobra emblem) — exact file copy */}
              <Image source={require('../../assets/icon-192.png')} style={styles.logoIconImg} resizeMode="cover" />
            </View>
            <Image
              source={require('../../assets/dashboard-logo.jpeg')}
              style={styles.headerLogo}
              resizeMode="contain"
              accessibilityLabel="NaagMoney logo"
            />
          </Pressable>

          {/* Right controls — chips wallet · Ad-Free badge · tickets · 3-dot */}
          <View style={styles.headerRight}>
            {/* Chips wallet — RAW number with thousands separators (web parity) */}
            <View style={[styles.chipPill, { backgroundColor: hexAlpha(theme.chips, 0.1), borderColor: hexAlpha(theme.chips, 0.2) }]}>
              <Animated.View style={{ opacity: coinPulse }}>
                <CoinsIcon size={12} color={theme.chips} />
              </Animated.View>
              {/* H8 (web md:text-xs, page.tsx:767): chips value grows to 12px ≥768px viewport */}
              <Text style={[styles.chipPillText, { color: theme.chips }, width >= 768 && styles.chipPillTextMd]}>{chips}</Text>
            </View>

            {/* Ad-Free pass badge (only while active; "No Ads" label ≥640px) */}
            {adFreeActive && (
              <View style={styles.adFreeBadge} accessibilityLabel="Ad-Free Pass active">
                <ShieldCheckIcon size={12} color={theme.emerald400} />
                {width >= 640 ? <Text style={styles.adFreeText}>No Ads</Text> : null}
              </View>
            )}

            {/* Virtual Tickets — tap for info popover (web DropdownMenu) */}
            <Pressable
              onPress={() => {
                unlockAudio();
                setTicketsInfoOpen(true);
              }}
              hitSlop={12}
              style={({ pressed }) => [
                styles.ticketsPill,
                {
                  backgroundColor: hexAlpha(theme.reward, 0.1),
                  borderColor: hexAlpha(theme.reward, 0.2),
                },
                pressed && styles.pressed,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Virtual Tickets info"
            >
              <TicketIcon size={12} color={theme.reward} />
              <Text style={[styles.ticketsText, { color: theme.reward }]}>{tickets}</Text>
            </Pressable>

            {/* Mobile 3-dot menu (Rules + Settings + Sign Out) */}
            <Pressable
              onPress={() => {
                unlockAudio();
                setHeaderMenuOpen(true);
              }}
              hitSlop={8}
              style={({ pressed }) => [styles.dotsBtn, isLight && styles.dotsBtnLight, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel="Menu"
            >
              <MoreHorizontalIcon size={14} color={theme.slate400} />
            </Pressable>
          </View>
        </View>
      </View>

      {/* ── MAIN ── */}
      {tab === 'dashboard' ? (
        <Animated.View style={[styles.main, { opacity: fade, transform: [{ translateY: fadeY(fade) }] }]}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.dashboardContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <DashboardPanel onNavigate={setTabPersist} lastResult={lastResult} />
          </ScrollView>
        </Animated.View>
      ) : (
        <Animated.View style={[styles.main, { opacity: fade, transform: [{ translateY: fadeY(fade) }] }]}>
          {/* Mobile compact panel header (web page.tsx:1069-1075) */}
          <PanelHeader title={PANEL_TITLES[tab] || tab} onBack={goDashboard} />
          <ScrollView
            style={{ flex: 1 }}
            // Arena (Play) + Store (Ad-Free) + Championship + Shop + Profile
            // stations: the web shell gives THESE stations ZERO wrapper padding
            // at mobile — the panel cards run full-bleed to the screen edge and
            // carry their own internal padding (arena-selector p-0; AdFree.tsx
            // :193 p-3 sm:p-5, championships.tsx :374 p-2.5, cosmetics-shop.tsx
            // :506 p-3, player-profile.tsx :926 p-2.5, each inside their own
            // rounded-2xl card — LIVE-DOM: championships root = adfree ROOT =
            // cosmetics-shop ROOT = profile ROOT = 390px wide, container
            // padding 0). The shared panelContent (12/10) made those cards 366px
            // instead of 390px (LIVE-DOM re-verified 2026-11-24 shop + profile
            // audits; 2026-11-25 claims audit adds 'rewards' — the web daily
            // claims panel is 390px edge-to-edge with top flush at y=100 too;
            // 2026-11-25 HOF audit adds 'halloffame' — web hall-of-fame.tsx
            // root card is also 390px edge-to-edge, top flush at y=100;
            // 2026-11-25 season-pass audit adds 'seasonpass' — web
            // season-pass.tsx root card is 390px edge-to-edge (x=0, w=390).
            // 2026-11-25 clips audit adds 'clips' — web clip-showcase.tsx root
            // card is 390px edge-to-edge (x=0, w=390, top flush at y=100).
            // 2026-11-25 ranks audit adds 'leaderboard' — web leaderboards.tsx
            // root card is 390px edge-to-edge (x=0, w=390, top flush at y=100;
            // LIVE-DOM re-verified: panel rect x=0 w=390 inside the bare
            // flex-1 overflow-y-auto wrapper of page.tsx :1082).
            // 2026-11-26 social audit adds 'social' — web social-panel.tsx:659
            // root card is 390px edge-to-edge (x=0, w=390, top flush at y=100).
            // 2026-11-26 clans audit adds 'clans' — web clan-system.tsx:508
            // root card is 390px edge-to-edge (x=0, w=390, top flush at y=100;
            // LIVE-DOM re-verified: rounded-2xl card border/bg runs full-bleed).
            contentContainerStyle={tab === 'arena' || tab === 'store' || tab === 'championships' || tab === 'shop' || tab === 'profile' || tab === 'rewards' || tab === 'halloffame' || tab === 'seasonpass' || tab === 'clips' || tab === 'leaderboard' || tab === 'social' || tab === 'clans' ? styles.panelContentFullBleed : styles.panelContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            <PanelRouter
              tab={tab}
              onInspectPlayer={handleInspectPlayer}
              onToast={handlePanelToast}
              onJoinArena={(id) => {
                // ONLINE joins pass through the pre-join ad gate first —
                // never mid-gameplay (web handlePlayArena parity).
                unlockAudio();
                setGateArenaId(id);
              }}
              onJoinOffline={(id) => {
                // PRACTICE arenas start the local bot match immediately (no gate,
                // no server) — exactly like the website.
                unlockAudio();
                setActiveMode('offline');
                setActiveArena(id);
              }}
              onNavigate={setTabPersist}
            />
          </ScrollView>
        </Animated.View>
      )}

      {/* ── BOTTOM TAB BAR (web bottom-tab-bar.tsx) ── */}
      <BottomTabBar activeTab={tab} onTabChange={setTabPersist} onMoreOpen={() => setMoreOpen(true)} />

      {/* ── MORE MENU OVERLAY (web more-menu.tsx) ── */}
      <MoreMenu
        isOpen={moreOpen}
        onClose={() => setMoreOpen(false)}
        onSelectTab={setTabPersist}
        isAdmin={isAdmin}
        clanInviteCount={clanInviteCount}
      />

      {/* ── Virtual Tickets info popover (web DropdownMenuContent w-64 bg-card
          border-border; LIGHT: [data-slot=dropdown-menu-content] → white +
          #fcd34d + 0 10px 25px -5px rgba(180,83,9,0.2)). NO dim backdrop on
          the web (Radix adds none) — transparent Pressable only closes. ── */}
      <Modal visible={ticketsInfoOpen} transparent animationType="fade" onRequestClose={() => setTicketsInfoOpen(false)}>
        <Pressable style={styles.popoverBackdrop} onPress={() => setTicketsInfoOpen(false)}>
          <View style={[styles.popoverCard, styles.popoverSurfaceCard, { top: insets.top + 56 }]}>
            <View style={[styles.popoverHeader, { borderBottomColor: isLight ? '#FCD34D' : '#2A2A2E' }]}>
              <TicketIcon size={14} color={theme.gold} />
              <Text style={styles.popoverTitle}>Virtual Tickets</Text>
            </View>
            <Text style={styles.popoverBody}>
              Each ticket = one free entry to the{' '}
              <Text style={styles.popoverStrong}>Jade Corridor</Text> arena (a 1,000-chip arena). No
              buyIn, no ad — straight in.
            </Text>
            <Text style={[styles.popoverBody, styles.popoverBody2]}>Get more tickets with an Ad-Free Time Pass.</Text>
            <Pressable
              onPress={() => {
                setTicketsInfoOpen(false);
                setTabPersist('store');
              }}
              style={({ pressed }) => [styles.popoverItem, pressed && styles.popoverItemPressed]}
              accessibilityRole="button"
              accessibilityLabel="Go Ad-Free"
            >
              <ShieldCheckIcon size={16} color={theme.primary} />
              <Text style={styles.popoverItemText}>Go Ad-Free</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* ── Header 3-dot menu (web page.tsx mobile DropdownMenu w-44
          bg-slate-900 border-slate-800; LIGHT: white + #fcd34d) ── */}
      <Modal visible={headerMenuOpen} transparent animationType="fade" onRequestClose={() => setHeaderMenuOpen(false)}>
        <Pressable style={styles.popoverBackdrop} onPress={() => setHeaderMenuOpen(false)}>
          <View style={[styles.popoverCard, styles.menuCard, styles.popoverSurfaceMenu, { top: insets.top + 56 }]}>
            <View style={styles.menuHead}>
              <Text style={styles.menuHeadText}>
                {player?.name ?? 'Guest'} · LVL {player?.level ?? 1}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                setHeaderMenuOpen(false);
                setRulesOpen(true);
              }}
              style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
              accessibilityRole="button"
              accessibilityLabel="Rules and guide"
            >
              <BookOpenIcon size={16} color={theme.primary} />
              <Text style={styles.menuItemText}>Rules & Guide</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setHeaderMenuOpen(false);
                setSettingsOpen(true);
              }}
              style={({ pressed }) => [styles.menuItem, pressed && styles.menuItemPressed]}
              accessibilityRole="button"
              accessibilityLabel="Settings"
            >
              <SettingsIcon size={16} color={theme.slate400} />
              <Text style={styles.menuItemText}>Settings</Text>
            </Pressable>
            <View style={styles.menuSeparator} />
            <Pressable
              onPress={() => {
                setHeaderMenuOpen(false);
                logout();
              }}
              style={({ pressed }) => [styles.menuItem, styles.menuItemDanger, pressed && styles.menuItemPressed]}
              accessibilityRole="button"
              accessibilityLabel="Sign out"
            >
              <LogOutIcon size={16} color={theme.red400} />
              <Text style={[styles.menuItemText, { color: theme.red400 }]}>Sign Out</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {/* ── Toasts (sonner parity) ── */}
      <ToastHost topInset={insets.top + 7} />

      {/* ── Settings modal (web settings-section cards) ── */}
      <SettingsModal visible={settingsOpen} onClose={() => setSettingsOpen(false)} onLogout={() => void logout()} />

      {/* Official Guide & Rules (3-dot menu → all 23 sections) */}
      <RulesModal visible={rulesOpen} onClose={() => setRulesOpen(false)} />

      {/* Player dossier (web player-inspector-modal DOSSIER portion) */}
      <PublicDossierModal
        visible={inspectTag !== null}
        userTag={inspectTag}
        onClose={() => setInspectTag(null)}
      />

      {/* Pre-join ad gate (web parity — gate first, never mid-gameplay) */}
      {gateArenaId ? (
        <JoinGateModal
          arenaId={gateArenaId}
          visible={true}
          onClose={() => setGateArenaId(null)}
          onProceed={(useTicket) => {
            setJoinUseTicket(useTicket);
            setGateArenaId(null);
            setActiveMode('online');
            setActiveArena(gateArenaId);
          }}
          onGoAdFree={() => {
            setGateArenaId(null);
            setTabPersist('store');
          }}
        />
      ) : null}

      {/* Session boot — full-screen brown gradient + logo + spinner (web
          page.tsx:609-621), covering the shell until the player profile lands. */}
      {!player ? <View style={StyleSheet.absoluteFill}><BootLoading /></View> : null}
    </View>
  );
}

/** va-fade-in rise: 6px → 0 across the same 350ms ease-out timing. */
function fadeY(anim: Animated.Value): Animated.AnimatedInterpolation<number> {
  return anim.interpolate({ inputRange: [0, 1], outputRange: [6, 0] });
}

/** #RRGGBB → rgba(r,g,b,a) for the web's /10-/20 tint utilities. */
function hexAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function PanelRouter({
  tab,
  onJoinArena,
  onJoinOffline,
  onNavigate,
  onInspectPlayer,
  onToast,
}: {
  tab: TabId;
  onJoinArena: (arenaId: string) => void;
  onJoinOffline: (arenaId: string) => void;
  onNavigate: (tab: string) => void;
  onInspectPlayer: (tag: string) => void;
  onToast: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}) {
  switch (tab) {
    case 'arena':
      return <ArenaSelector onJoin={onJoinArena} onJoinOffline={onJoinOffline} />;
    case 'leaderboard':
      return <Leaderboards onToast={onToast} onInspectPlayer={onInspectPlayer} />;
    case 'store':
      return <AdFreePanel />;
    case 'rewards':
      return <DailyRewards />;
    case 'shop':
      return <ShopPanel />;
    case 'profile':
      return <ProfilePanel />;
    case 'clans':
      return <ClansPanel />;
    case 'social':
      return <SocialPanel onInspectPlayer={onInspectPlayer} onToast={onToast} />;
    case 'seasonpass':
      return <SeasonPassPanel />;
    case 'championships':
      return <ChampionshipsPanel onInspectPlayer={onInspectPlayer} />;
    case 'halloffame':
      return <HallOfFamePanel onToast={onToast} onInspectPlayer={onInspectPlayer} />;
    case 'clips':
      return <ClipsPanel onInspectPlayer={onInspectPlayer} />;
    case 'admin':
      return <AdminPanel />;
    default:
      return null;
  }
}

// Theme-reactive stylesheet: module-scope StyleSheet.create bakes import-time
// (dark) token values forever — makeStyles + useStyles rebuilds on theme flip.
// ALL radii follow the live site's @theme scale (globals.css:58-61):
//   rounded-sm 6 · rounded-md 8 · rounded-lg 10 · rounded-xl 14 · rounded-2xl 16
//   (--radius 0.625rem; rounded-lg = var(--radius) = 10px, rounded-xl = +4).
// LIVE-DOM verified 2026-11-24: chips/tickets/dots pills, stat cards,
// challenge cards = 10px; CTA + logo button = 14px.
function makeStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
  fill: { flex: 1, backgroundColor: theme.background },
  // sticky top-0 border-b border-slate-900 bg-slate-950/80 — bg/border come
  // from theme tokens so light mode re-skins the chrome (web globals.css).
  // Web header container px-2 = 8px (logoBtn adds its own px-2/py-1):
  // live DOM — icon tile lands at x=16 (8 container + 8 button padding).
  header: {
    paddingHorizontal: 8,
    paddingBottom: 5, // web py-5 around the 44px logo row → header 55px total (light 6 → 57px)
    zIndex: 40,
  },
  // html.light header box-shadow: 0 2px 10px rgba(180,83,9,0.10).
  headerShadowLight: {
    shadowColor: '#B45309',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  headerInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  // web px-2 py-1 rounded-xl gap-1.5 (live: padding 4px 8px, gap 6, radius 14).
  logoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 14,
    minWidth: 44,
    minHeight: 44,
  },
  // LIGHT only (html.light .va-header-logo-btn): dark navy badge tile +
  // amber border + shadows (gradient painted by an absoluteFill LinearGradient).
  // boxShadow = web globals.css:658 EXACT string (0 2px 8px rgba(0,0,0,0.22),
  // 0 0 10px rgba(245,163,62,0.12)) — the old single-layer shadow dropped the
  // 0.12 amber halo layer.
  logoBtnLight: {
    borderWidth: 1,
    borderColor: 'rgba(245,163,62,0.45)',
    overflow: 'hidden',
    boxShadow: '0 2px 8px rgba(0,0,0,0.22), 0 0 10px rgba(245,163,62,0.12)',
  },
  // H7 (web page.tsx:754): w-8 h-8 rounded-lg (=10px) tile with border-gold-dark/30
  // + shadow-md shadow-gold-dark/40. Light mode: --gold-dark = #78350F.
  // boxShadow = Tailwind shadow-md two-layer EXACT (0 4px 6px -1px + 0 2px 4px
  // -2px) with the theme's gold-dark at /40 — the old single-layer RN shadow
  // missed both negative spreads, so the glow extended ~1px further on every
  // side (the "logo glow too bright" report).
  logoIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(154,123,46,0.3)', // border-gold-dark/30 (dark #9A7B2E)
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 4px 6px -1px rgba(154,123,46,0.4), 0 2px 4px -2px rgba(154,123,46,0.4)', // shadow-md gold-dark/40 (dark #9A7B2E)
  },
  logoIconLight: {
    borderColor: 'rgba(120,53,15,0.3)', // --gold-dark light #78350F /30
    boxShadow: '0 4px 6px -1px rgba(120,53,15,0.4), 0 2px 4px -2px rgba(120,53,15,0.4)', // shadow-md with light --gold-dark #78350F
  },
  logoIconImg: { width: 32, height: 32 },
  // RNW quirk (patch 20261122.4): aspectRatio + maxWidth 180 let the Image's
  // inline natural-width hint (1600px) stretch the wordmark — explicit
  // web-measured 102×34 is pixel-exact (site: x=54 y=10 w=102 h=34).
  headerLogo: { width: 102, height: 34 },
  // web gap-0.5 (page.tsx:763) — 2px, not 4
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  // bg-chips/10 border-chips/20 rounded-lg(=10px) px-1.5 py-0.5 gap-1
  chipPill: {
    backgroundColor: 'rgba(232,197,71,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(232,197,71,0.2)',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  // text-[10px] font-bold font-mono text-chips tabular-nums
  chipPillText: {
    fontSize: 10,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    fontVariant: ['tabular-nums'],
  },
  // web md:text-xs (page.tsx:767) — applied ≥768px viewport (H8)
  chipPillTextMd: { fontSize: 12 },
  // bg-emerald-500/10 border-emerald-500/20 rounded-lg px-1.5 py-0.5 gap-1
  adFreeBadge: {
    backgroundColor: 'rgba(16,185,129,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  adFreeText: { color: theme.emerald400, fontSize: 11, fontWeight: '700' },
  // bg-reward/10 border-reward/20 rounded-lg px-1.5 py-0.5 gap-1 (no minHeight — U5)
  // (tints come from theme.reward at render time — see ticketsPill usage)
  ticketsPill: {
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  ticketsText: {
    fontSize: 11,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    fontVariant: ['tabular-nums'],
  },
  // w-7 h-7 rounded-lg(=10px) bg-slate-900/60 border-slate-800/80 — theme.card
  // dark is now the EXACT web rgba(15,23,42,0.6); light flips white + #fde68a
  // (live: bg rgb(255,255,255), border rgb(253,230,138)) + warm shadow.
  dotsBtn: {
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // html.light [class*="bg-slate-900"] box-shadow (0 2px 6px -1px rgba(180,83,9,0.08)
  // + 0 1px 3px rgba(180,83,9,0.05)) — applies to the dots button in light mode.
  dotsBtnLight: {
    shadowColor: '#B45309',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  main: { flex: 1, minHeight: 0 },
  // web px-3 py-2.5 gap-2.5 — uniform 10px, no extra bottom padding.
  dashboardContent: { paddingHorizontal: 12, paddingVertical: 10, gap: 10 },
  panelContent: { paddingHorizontal: 12, paddingVertical: 10, gap: 10 },
  // Web arena station wrapper: 0/0 (page.tsx → main → scroll div → #arena-selector,
  // all pad 0 measured live at 390px). Card = full-bleed 390px, content top =
  // flush under the PLAY ARENA header (gap 0).
  panelContentFullBleed: { paddingHorizontal: 0, paddingVertical: 0 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] }, // spec §07 active:scale-[0.98]
  // Popovers (web DropdownMenuContent: rounded-md p-1 shadow-md — radius 8,
  // padding 4). Radix renders NO dim overlay on the web → transparent backdrop.
  popoverBackdrop: { flex: 1, backgroundColor: 'transparent' },
  popoverCard: {
    position: 'absolute',
    right: 8,
    width: 256,
    borderRadius: 8,
    borderWidth: 1,
    padding: 4,
    gap: 0,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  // Tickets popover surface: bg-card border-border (dark #1A1A1D/#2A2A2E);
  // LIGHT: [data-slot=dropdown-menu-content] → white + #fcd34d + warm shadow.
  popoverSurfaceCard: {
    backgroundColor: light ? '#FFFFFF' : '#1A1A1D',
    borderColor: light ? '#FCD34D' : '#2A2A2E',
    ...(light
      ? {
          shadowColor: '#B45309',
          shadowOpacity: 0.2,
          shadowRadius: 25,
          shadowOffset: { width: 0, height: 10 },
          elevation: 8,
        }
      : {}),
  },
  // 3-dot menu surface: w-44 bg-slate-900 border-slate-800 (#0F172A/#1E293B);
  // LIGHT: white + #fcd34d (same [data-slot] override as above).
  popoverSurfaceMenu: {
    backgroundColor: light ? '#FFFFFF' : '#0F172A',
    borderColor: light ? '#FCD34D' : '#1E293B',
    ...(light
      ? {
          shadowColor: '#B45309',
          shadowOpacity: 0.2,
          shadowRadius: 25,
          shadowOffset: { width: 0, height: 10 },
          elevation: 8,
        }
      : {}),
  },
  // Tickets popover header: px-3 py-2 border-b mb-1 (inside the p-1 card).
  popoverHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1, marginBottom: 4 },
  // text-xs font-bold text-gold (dark #D4AF37 / light #B45309 = theme.gold).
  popoverTitle: { color: theme.gold, fontSize: 12, fontWeight: '700' },
  // text-[11px] text-muted-foreground mt-1 leading-relaxed — --muted-foreground
  // dark #8F8A82 / light #334155 (NOT the slate-400 mutedForeground token).
  popoverBody: { color: light ? '#334155' : '#8F8A82', fontSize: 11, lineHeight: 18, paddingHorizontal: 8, marginTop: 4 },
  popoverBody2: { marginTop: 6 },
  // strong.text-foreground → --foreground #F5F5F0 dark / #0F172A light.
  popoverStrong: { color: light ? '#0F172A' : '#F5F5F0', fontWeight: '700' },
  // DropdownMenuItem: px-2 py-1.5 rounded-sm(6) gap-2 + svg mr-2 (16px gap).
  popoverItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  // Go Ad-Free focus:bg-primary/10 → rgba(212,175,55,0.1) dark;
  // light --primary #F5A33E → rgba(245,163,62,0.1).
  popoverItemPressed: { backgroundColor: light ? 'rgba(245,163,62,0.1)' : 'rgba(212,175,55,0.1)' },
  popoverItemText: { color: theme.slate100, fontSize: 11, fontWeight: '700', lineHeight: 20 },
  menuCard: { width: 176 },
  // Menu header: px-1.5 py-1 border-b mb-0.5.
  menuHead: { paddingHorizontal: 6, paddingVertical: 4, borderBottomWidth: 1, borderBottomColor: light ? '#FDE68A' : '#1E293B', marginBottom: 2 },
  // text-[11px] text-slate-500 font-mono
  menuHeadText: { color: theme.info, fontSize: 11, fontFamily: MONO, lineHeight: 15 },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  // focus:bg-slate-800 → #1E293B dark; light [class*="bg-slate-800"] → #f8fafc.
  menuItemPressed: { backgroundColor: light ? '#F8FAFC' : '#1E293B' },
  // focus:bg-red-950/40 (web :869) — html.light remaps red-950 → #fef2f2 (H6)
  menuItemDanger: { backgroundColor: light ? '#FEF2F2' : 'rgba(69,10,10,0.4)' },
  // Item text inherits slate-100 (#F1F5F9 dark / #0f172a light).
  menuItemText: { color: theme.slate100, fontSize: 11, lineHeight: 20 },
  // DropdownMenuSeparator bg-slate-800 → #1E293B dark / #f8fafc light.
  menuSeparator: { height: 1, backgroundColor: light ? '#F8FAFC' : '#1E293B', marginVertical: 2 },
  });
}

export default HomeScreen;
