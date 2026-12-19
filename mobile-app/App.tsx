// ============================================================================
// App.tsx — root component (state-based routing, mirroring the web SPA shell)
// ============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { View, StatusBar, AppState, Platform, Pressable, Linking, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from '@/state/AuthProvider';
import { AuthScreen } from '@/screens/AuthScreen';
import { HomeScreen } from '@/screens/HomeScreen';
import { IntroScreen } from '@/screens/IntroScreen';
import { theme, toast } from '@/components/ui';
import { storage } from '@/lib/storage';
import { getSettings } from '@/lib/settings';
import { SUPPORT_EMAIL } from '@/config/env';
import { SkullIcon } from '@/lib/icons';
import { flushMusicPosition, setMusicAllowed, startMusic, unlockAudio } from '@/lib/audio';
import {
  consumeExchangeCode,
  detectOAuthReturn,
  isSessionLive,
  takeClosedOAuthPopup,
  clearOAuthFlowFlag,
  OAUTH_POPUP_NAME,
  type OAuthReturnInfo,
} from '@/lib/oauth-return';
import { applyBootOrientation } from '@/lib/orientation';
import { useImmersiveMode } from '@/lib/immersive';
import * as KeepAwake from 'expo-keep-awake';
import { Loading } from '@/components/ui';
import { BootLoading } from '@/components/BootLoading';
import { useLoadFonts } from '@/lib/fonts';
import { ensureSkiaTypefaces } from '@/game/skia-web-typefaces';
import { auditStartupSecurity } from '@/security/anti-tamper';
import { initRaspTelemetry } from '@/security/rasp';

// Kick the WEB Skia typeface fetch at boot (no-op on native) so the game
// renderers have real Geist glyphs by the first match instead of the empty
// CanvasKit system FontMgr (all Skia canvas text was invisible).
void ensureSkiaTypefaces();

// BUILD MARKER — one-time console stamp pinned to the exact deployed bundle.
// Every bug report can be matched against this line in the console log, so a
// stale cached bundle can never be mistaken for the current build again.
// Bump NM_BUILD_ID on every redeploy. Uses console.info (not log) because the
// release babel config strips console.log but preserves info/warn/error.
const NM_BUILD_ID = 'nm-native-20261214.10-intro-watchdog';
const g = globalThis as { __NM_BUILD_LOGGED__?: boolean };
if (!g.__NM_BUILD_LOGGED__) {
  g.__NM_BUILD_LOGGED__ = true;
  console.info(
    `[Build] ${NM_BUILD_ID} — freeRASP + Play Integrity + HMAC signals (layers 3+5)`,
  );
}

// Security playbook Layer 3 v1 — release-only runtime audit (detect-and-log,
// never blocks; see src/security/anti-tamper.ts header for the honest scope).
void auditStartupSecurity();

// Layers 3+5 v2 — freeRASP + Play Integrity + HMAC-signed signals to
// /api/security/signal. Fire-and-forget, native-only, web no-op (see
// src/security/rasp.ts header for the honest scope).
void initRaspTelemetry();

function Root() {
  const { status, banned } = useAuth();

  // Session-boot gate — web (home)/page.tsx:609-621 (gradient + logo + spinner).
  if (status === 'loading') {
    return <BootLoading />;
  }

  if (banned) {
    // Audit U10 (web auth-gate.tsx:170-191) — banned accounts get an explicit
    // dark card: skull tile + "Account Banned" title + muted copy + mailto
    // support link. The web screen renders inside a `dark` wrapper, so the
    // dark web-true constants are pinned here (theme tokens could flip light).
    return (
      <View style={BAN_STYLES.screen}>
        <View style={BAN_STYLES.card}>
          <View style={BAN_STYLES.tile}>
            <SkullIcon size={20} color="#F87171" />
          </View>
          <Text style={BAN_STYLES.title}>Account Banned</Text>
          <Text style={BAN_STYLES.copy}>
            This account has been suspended for violating the arena rules. If you believe this is
            a mistake, contact support with your player tag.
          </Text>
          <Pressable
            onPress={() =>
              void Linking.openURL(
                `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('NaagMoney — Ban Appeal')}`,
              ).catch(() => undefined)
            }
            hitSlop={6}
            accessibilityRole="link"
            accessibilityLabel={`Email support at ${SUPPORT_EMAIL}`}
          >
            <Text style={BAN_STYLES.link}>{SUPPORT_EMAIL}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return status === 'signedIn' ? <HomeScreen /> : <AuthScreen />;
}

// ============================================================================
// OAuthReturnGate — the single splash between "left for Google consent" and
// "back inside the app" (web same-tab return). Redeems the one-time exchange
// code into THIS origin's cookie jar, refreshes the session, then hands over
// to Root: a signed-in user lands DIRECTLY in the lobby — no intro replay,
// no login-screen flash (the exact wrong sequence the old second-tab flow
// produced). A failed exchange drops to the login screen with a toast.
// ============================================================================
function OAuthReturnGate({ code, onDone }: { code: string; onDone: () => void }) {
  const { refresh } = useAuth();
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let ok = false;
      try {
        ok = await consumeExchangeCode(code);
      } catch {
        ok = false;
      }
      if (cancelled) return;
      if (!ok && !(await isSessionLive())) {
        // The exchange code is SINGLE-USE — a racing window (the consent
        // popup's severed-opener fallback) may have redeemed it first and the
        // loser sees a 400. Only alarm the user when NO session landed.
        toast.error('Google sign-in could not be completed. Please try again.');
      }
      try {
        await refresh();
      } catch {
        /* refresh has its own retry/fallback — belt and braces */
      }
      if (cancelled) return;
      // GUARANTEED GATE EXIT (2026-11-30): refresh() above is failure-isolated
      // (the boot refresh retries anyway) and consumeExchangeCode is now
      // time-bounded in oauth-return.ts (15s + retry) — no stalled request or
      // thrown cosmetic step can strand the user on this splash forever.
      // Fresh Google sign-in → land on the HOME (dashboard) tab (same rule as
      // the password/guest/Apple sign-ins in AuthProvider.resetToHomeTab).
      try {
        storage.setItem('va_main_tab', 'dashboard');
      } catch {
        /* cosmetic only — never block the gate */
      }
      // Lobby-music parity with a normal signed-in boot: the intro (which
      // normally kicks the theme off) is intentionally skipped on this
      // continuation, so start the theme here per the user's music setting.
      // Web: if the browser has not granted audio activation yet this only
      // sets the wanted-flag and the first tap anywhere starts it (App.tsx
      // global unlock listener). Native: starts immediately (no autoplay
      // policy exists on Android/iOS).
      try {
        if (getSettings().music) {
          unlockAudio();
          setMusicAllowed(true);
          startMusic();
        } else {
          setMusicAllowed(false);
        }
      } catch {
        /* cosmetic only — never block the gate */
      }
      onDone();
    })();
    return () => {
      cancelled = true;
    };
  }, [code, refresh, onDone]);
  return <SilentOAuthHold />;
}

// ============================================================================
// SilentOAuthHold — (2026-11-30 user request: "remove the 'Completing Google
// sign-in…' screen and directly show the welcome page"). The exchange between
// Google consent and the app is still real network work (single-use code →
// session cookie → session refresh, 2 quick calls), so something must render
// while it runs — but it no longer shows the branded gold logo splash. A
// plain app-background screen replaces it: visually the app goes STRAIGHT
// from Google to the welcome page. Failures still toast over it.
// ============================================================================
function SilentOAuthHold() {
  return <View style={{ flex: 1, backgroundColor: theme.background }} />;
}

// ============================================================================
// OAuthPopupRelay — the app copy inside the CONSENT POPUP. After Google
// consent the popup lands back on THIS origin with #oauth-code=…; instead
// of booting a second lobby (intro replay + login flash — the old bug) it
// hands the code to the opener via postMessage and closes itself. The main
// page — whose AudioContext never died — consumes it and the theme keeps
// playing without a single silent second. If the opener reference was
// severed (rare browser edge) the relay falls back to consuming the code
// in place: the session cookie is shared across windows of the same
// origin, so the main page's popup watchdog picks the session up with a
// refresh().
// ============================================================================
function OAuthPopupRelay({ info }: { info: OAuthReturnInfo | null }) {
  const { refresh } = useAuth();
  useEffect(() => {
    // Relay first (fast path): the opener consumes the one-time code on the
    // page that never unloaded — music never stopped.
    let relayed = false;
    try {
      const opener = window.opener as Window | null;
      if (opener && !opener.closed) {
        if (info?.code) {
          opener.postMessage({ type: 'nm-oauth-relay', code: info.code }, window.location.origin);
          relayed = true;
        } else if (info?.error) {
          opener.postMessage({ type: 'nm-oauth-relay-error', error: info.error }, window.location.origin);
          relayed = true;
        }
      }
    } catch {
      /* opener severed — fall through to the self-consume fallback */
    }
    if (!info?.code) {
      // Error / empty path: the toast fires on the main page (relayed).
      // Close as soon as the opener got the message (or shortly after).
      const t = setTimeout(() => window.close(), relayed ? 300 : 1200);
      return () => clearTimeout(t);
    }
    if (relayed) {
      // The opener owns the single-use code now — a self-consume here would
      // race it and one of us gets a 400. Close promptly; the opener's
      // watchdog refresh() picks the session up if anything goes wrong.
      const t = setTimeout(() => window.close(), 400);
      return () => clearTimeout(t);
    }
    // OPENER SEVERED (Google's COOP isolation / browser quirks null out
    // window.opener after the consent round-trip): redeem the code HERE,
    // IMMEDIATELY.
    //
    // FATAL ORDERING BUG (found by live agent-browser reproduction of the
    // "Google sign-in could not be completed" report, 2026-11-30): the old
    // code scheduled window.close() at 1200ms but the self-consume only at
    // 1500ms — the popup DIED BEFORE THE EXCHANGE RAN, the one-time code
    // expired unused (120s TTL), and Google sign-in silently failed EVERY
    // time the relay path was unavailable. Now: consume first, close after
    // the exchange settles.
    let closed = false;
    const closeNow = () => {
      if (closed) return;
      closed = true;
      try {
        window.close();
      } catch {
        /* blocked — the user closes it */
      }
    };
    void (async () => {
      try {
        await consumeExchangeCode(info.code as string);
        await refresh();
      } catch {
        /* the code is dead either way — nothing more we can do here */
      }
      closeNow();
    })();
    // Safety net — never let the popup hang if the exchange stalls.
    const t = setTimeout(closeNow, 8000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <SilentOAuthHold />;
}

// ============================================================================
// OAuthPopupHost — main-page half of the popup flow. Listens for the relay
// message, consumes the code with the SAME sequence as the same-tab gate
// (exchange → refresh → HOME tab → theme), and watches the popup: a popup
// that closed WITHOUT a relay (user closed it / cancelled the consent / the
// severed-opener fallback consumed the code itself) triggers a refresh so
// the shared cookie is picked up. Rendered inside AuthProvider so it can
// refresh the session from anywhere.
// ============================================================================
function OAuthPopupHost() {
  const { refresh } = useAuth();
  const [relayCode, setRelayCode] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      const d = e.data as { type?: string; code?: string; error?: string } | null;
      if (!d || typeof d !== 'object') return;
      if (d.type === 'nm-oauth-relay' && typeof d.code === 'string' && d.code) {
        clearOAuthFlowFlag();
        setRelayCode(d.code);
      } else if (d.type === 'nm-oauth-relay-error' && typeof d.error === 'string') {
        toast.error(
          d.error === 'csrf_mismatch'
            ? 'Google sign-in session expired. Please try again.'
            : `Google sign-in could not be completed (${d.error}). Please try again.`,
        );
      } else if (d.type === 'nm-oauth-session-landed') {
        // The relay page consumed the code ITSELF (severed-opener path): the
        // session cookie already landed in this shared jar — just refresh.
        clearOAuthFlowFlag();
        void refresh();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [refresh]);

  // Popup watchdog (600ms poll — popup.closed is the only cross-window
  // signal that survives every browser).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const t = setInterval(() => {
      if (takeClosedOAuthPopup()) void refresh();
    }, 600);
    return () => clearInterval(t);
  }, [refresh]);

  // Consume the relayed code — the AudioContext on THIS page is still
  // running, so the theme starts instantly (no autoplay-policy wait).
  useEffect(() => {
    if (!relayCode) return;
    void (async () => {
      let ok = false;
      try {
        ok = await consumeExchangeCode(relayCode);
      } catch {
        ok = false;
      }
      if (!ok && !(await isSessionLive())) {
        // The code is single-use and the popup's severed-opener fallback
        // may have redeemed it first — the loser's 400 is NOT a failure if
        // the winner landed the session in the shared jar. Only alarm the
        // user when NO session exists after the refresh.
        toast.error('Google sign-in could not be completed. Please try again.');
      }
      // GUARANTEED SPLASH EXIT (2026-11-30): every step below is
      // failure-isolated — no thrown error or stalled call (consume is now
      // 15s-bounded with a retry) can keep this splash up forever.
      try {
        await refresh();
      } catch {
        /* never block the splash exit */
      }
      // Fresh Google sign-in → land on the HOME (dashboard) tab (same rule
      // as the password/guest/Apple sign-ins in AuthProvider.resetToHomeTab).
      try {
        storage.setItem('va_main_tab', 'dashboard');
      } catch {
        /* cosmetic only */
      }
      try {
        if (getSettings().music) {
          unlockAudio();
          setMusicAllowed(true);
          startMusic();
        } else {
          setMusicAllowed(false);
        }
      } catch {
        /* cosmetic only */
      }
      setRelayCode(null);
    })();
  }, [relayCode, refresh]);

  if (!relayCode) return null;
  return <SilentOAuthHold />;
}

// ============================================================================
// BAN_STYLES — web auth-gate.tsx:172-189 dark-true constants (max-w-sm card,
// red-500/30 border on red-500/5 bg, red tile, red-400 title, red-300 link).
// ============================================================================
const BAN_STYLES = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#0C0C0E', // web dark bg-background
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16, // px-4
  },
  card: {
    width: '100%',
    maxWidth: 384, // max-w-sm
    borderRadius: 12, // rounded-xl
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)', // border-red-500/30
    backgroundColor: 'rgba(239,68,68,0.05)', // bg-red-500/5
    padding: 24, // p-6
    gap: 12, // space-y-3
    alignItems: 'center', // text-center
  },
  // w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30.
  tile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: 'rgba(239,68,68,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: '#F87171', fontSize: 18, fontWeight: '700' }, // text-lg font-bold text-red-400
  copy: { color: '#8F8A82', fontSize: 14, textAlign: 'center', lineHeight: 20 }, // text-sm text-muted-foreground
  link: {
    color: '#FCA5A5', // text-red-300
    fontSize: 12, // text-xs font-bold
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});

// ============================================================================
// BootErrorBoundary — NEVER show a bare white/blank screen (the "preview is
// blank" report had no diagnosability: a render-time crash on the user's
// device unmounted the whole tree with zero feedback). Any uncaught render
// error now shows a readable dark card with the error text + a Reload
// button (web) instead of a blank page.
// ============================================================================
class BootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    // The build marker above pins the bundle; this pins the failure.
    console.error('[Boot] render crash —', error?.message ?? error);
  }

  render() {
    if (this.state.error) {
      return (
        <View style={BOOT_ERR_STYLES.screen}>
          <View style={BOOT_ERR_STYLES.card}>
            <Text style={BOOT_ERR_STYLES.title}>Something went wrong</Text>
            <Text style={BOOT_ERR_STYLES.copy} numberOfLines={6}>
              {this.state.error?.message ?? String(this.state.error)}
            </Text>
            {Platform.OS === 'web' && (
              <Pressable
                onPress={() => window.location.reload()}
                style={BOOT_ERR_STYLES.reloadBtn}
                accessibilityRole="button"
                accessibilityLabel="Reload the app"
              >
                <Text style={BOOT_ERR_STYLES.reloadTxt}>Reload</Text>
              </Pressable>
            )}
          </View>
        </View>
      );
    }
    return this.props.children;
  }
}

const BOOT_ERR_STYLES = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#0C0C0E', alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)',
    backgroundColor: 'rgba(239,68,68,0.05)',
    padding: 24,
    gap: 12,
    alignItems: 'center',
  },
  title: { color: '#F87171', fontSize: 18, fontWeight: '700' },
  copy: { color: '#8F8A82', fontSize: 13, textAlign: 'center', lineHeight: 18 },
  reloadBtn: {
    marginTop: 4,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#FACC15',
  },
  reloadTxt: { color: '#1a0f00', fontSize: 14, fontWeight: '700' },
});

export default function App() {
  // U1: load Geist Sans + Geist Mono BEFORE rendering Root (the boot Loading
  // view covers the gap so text never flashes with the system typeface).
  const { loaded: fontsLoaded } = useLoadFonts();
  const [ready, setReady] = useState(false);

  // FULL-SCREEN FIX (2026-12-02): hide the Android status bar + navigation
  // bar for the whole app (edge-to-edge was already enforced by targetSdk
  // 35 — the translucent bars floated OVER the game HUD). Swipe from the
  // bottom edge still reveals the nav bar temporarily (overlay-swipe).
  useImmersiveMode();

  // KEEP-AWAKE FIX (2026-12-02): the screen went to sleep while the app sat
  // open in menus / intro (the in-match useKeepAwake() in GameScreen /
  // OfflineGameScreen only covered active matches). Keep the screen awake
  // whenever the app is foregrounded, like other games do. Native-only
  // (no-op on web); the OS still sleeps normally once the app is backgrounded.
  KeepAwake.useKeepAwake();

  // MUSIC RESUME: persist the theme position the moment the app leaves the
  // foreground (shouldPlayInBackground=false pauses it) so the next cold
  // start resumes from the same spot instead of 0:00. The 15s interval save
  // alone loses up to 15s on a quick background/kill.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background' || s === 'inactive') flushMusicPosition();
    });
    return () => sub.remove();
  }, []);

  // WEB audio unlock: browsers only allow sound after a user gesture. The
  // website used the intro "Unmute & Enter Game" tap for this; the app has
  // no gate, so on web the first tap/anywhere (skip, login, anything) calls
  // unlockAudio() which starts/resumes the theme. Native ignores this (no
  // autoplay policy). Idempotent — unlockAudio is a one-way flag.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const unlock = () => unlockAudio();
    const opts: AddEventListenerOptions = { passive: true };
    window.addEventListener('pointerdown', unlock, opts);
    window.addEventListener('touchstart', unlock, opts);
    window.addEventListener('keydown', unlock, opts);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('touchstart', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Intro plays on EVERY cold start (web parity: the PWA/App plays the intro
  // on every fresh open — sessionStorage pwa_intro_played per session; a
  // native cold start IS a new session). AuthProvider stays mounted behind
  // the overlay and inits (CSRF/session refresh) while the intro plays —
  // same as the web auth-gate mounting behind the intro.
  //
  // OAUTH RETURN EXCEPTION (web): Google consent now round-trips THIS tab
  // (startOAuth navigates in place — the old window.open flow booted a
  // SECOND copy of the app in a new tab: intro replay, login-screen flash,
  // and the user logged in on two tabs of one account). The return is a
  // CONTINUATION of the same app session, not a cold start, so the intro
  // must never replay. detectOAuthReturn() runs synchronously BEFORE the
  // first render — the intro can never mount on an OAuth return.
  const [oauthReturn, setOauthReturn] = useState<OAuthReturnInfo | null>(
    () => detectOAuthReturn(),
  );
  const [introDone, setIntroDone] = useState(() => oauthReturn !== null);
  const handleOAuthGateDone = useCallback(() => setOauthReturn(null), []);

  // CONSENT POPUP detection — window.name survives the whole consent
  // round-trip, so the app copy inside the popup recognizes itself and
  // relays + self-closes instead of booting a second lobby.
  const isConsentPopup =
    Platform.OS === 'web' && typeof window !== 'undefined' && window.name === OAUTH_POPUP_NAME;

  // Server-sent OAuth failure (the return landed with #oauth-error=…): toast
  // once, then drop to the normal login screen (Root → AuthScreen).
  useEffect(() => {
    if (!oauthReturn?.error) return;
    toast.error(
      oauthReturn.error === 'csrf_mismatch'
        ? 'Google sign-in session expired. Please try again.'
        : `Google sign-in could not be completed (${oauthReturn.error}). Please try again.`,
    );
    setOauthReturn(null);
  }, [oauthReturn]);

  useEffect(() => {
    void (async () => {
      await storage.init();
      // OFFLINE ENGINE BRIDGE: the ported offline snake engine reads the
      // optional 'venom:bot-count' override through globalThis.__NM_LS__
      // (web uses localStorage). Bind after storage.init so getItem is live.
      (globalThis as any).__NM_LS__ = storage;
      applyBootOrientation();
      setReady(true);
    })();
  }, []);

  const booted = ready && fontsLoaded;

  return (
    <BootErrorBoundary>
    <SafeAreaProvider>
      {/* FULL-SCREEN FIX: hidden — the date/time/network strip the user saw
          overlapping the gameplay is gone. barStyle kept for the brief
          moment before the bar hides + for the web build (RN-web renders a
          fake bar via the theme). */}
      <StatusBar barStyle="light-content" hidden={true} animated={false} />
      <AuthProvider>
        {isConsentPopup ? (
          // The consent popup never renders the app itself — it relays the
          // return info to the opener and closes (see OAuthPopupRelay).
          <OAuthPopupRelay info={oauthReturn} />
        ) : booted ? (
          oauthReturn?.code ? (
            // Web OAuth return (same-tab fallback): redeem the one-time
            // exchange code behind a single branded splash, then land
            // straight in the app (lobby for signed-in, login for a
            // failed/cancelled exchange).
            <OAuthReturnGate code={oauthReturn.code} onDone={handleOAuthGateDone} />
          ) : introDone ? (
            <Root />
          ) : (
            <IntroScreen onComplete={() => setIntroDone(true)} />
          )
        ) : (
          <View style={{ flex: 1, backgroundColor: theme.background, justifyContent: 'center' }}>
            <Loading />
          </View>
        )}
        {/* Main-page popup host: relay listener + watchdog (web only). */}
        <OAuthPopupHost />
      </AuthProvider>
    </SafeAreaProvider>
    </BootErrorBoundary>
  );
}
