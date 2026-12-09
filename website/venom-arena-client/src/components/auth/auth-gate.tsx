'use client';

import { useState, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useAuth } from '@/components/providers/auth-provider';
import { GameRulesModal } from '@/components/modals/game-rules-modal';
import { CountryPicker } from '@/components/ui/country-picker';
import { SUPPORT_EMAIL, APP_STORE_URL, GOOGLE_PLAY_URL, getSettings, updateSettings } from '@/lib/settings';
import { AgeGate, ageGateComplete, type AgeGateValue } from '@/components/auth/age-gate';
import { toast } from 'sonner';
import {
  nativeAppleSignInAvailable,
  nativeSignInWithApple,
  appleDisplayName,
} from '@/lib/apple-sign-in';
import { apiUrl } from '@/lib/api-base';
import {
  playIntroAudio,
  stopIntroAudio,
  preloadIntroAudio,
  unlockAudio,
  startMusic,
  duckMusic,
  setMusicOverride,
} from '@/lib/audio';
import {
  Skull,
  Zap,
  LogIn,
  UserPlus,
  Ghost,
  Loader2,
  Eye,
  EyeOff,
  BookOpen,
  KeyRound,
  Mail,
  Shield,
} from 'lucide-react';

// ---------------------------------------------------------------------------
// Password strength calculator
// ---------------------------------------------------------------------------
function getPasswordStrength(pw: string): { label: string; color: string; width: string; score: number } {
  let score = 0;
  if (pw.length >= 6) score++;
  if (pw.length >= 10) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  if (score <= 1) return { label: 'Weak', color: 'bg-red-500', width: 'w-1/4', score };
  if (score <= 2) return { label: 'Fair', color: 'bg-orange-500', width: 'w-2/4', score };
  if (score <= 3) return { label: 'Good', color: 'bg-yellow-500', width: 'w-3/4', score };
  return { label: 'Strong', color: 'bg-emerald-500', width: 'w-full', score };
}

// ---------------------------------------------------------------------------
// Guest Play Section — country picker + play button
// ---------------------------------------------------------------------------
function GuestPlaySection({ busy, onPlay }: { busy: boolean; onPlay: (country: string, gate: AgeGateValue) => Promise<boolean> }) {
  const [selected, setSelected] = useState('');
  // P0-AGE-GATE: guest accounts also must pass the 13+ / Terms gate so the
  // App Store (4.8) + Play Families + GDPR Art. 8 requirement covers every
  // entry path — guest is the easiest path to bypass a register-only gate.
  const [gate, setGate] = useState<AgeGateValue>({ age: false, terms: false });
  const gateComplete = ageGateComplete(gate);

  return (
    <div className="space-y-1.5">
      {/* Country selector — REQUIRED */}
      <CountryPicker selected={selected} onSelect={setSelected} label="Select your country" requiredMark allowClear showRegionBadge />

      {/* Age + Terms gate (shared with Register) */}
      <AgeGate value={gate} onChange={setGate} idPrefix="guest" />

      {/* Play button — disabled until country is selected AND gate is complete */}
      <Button
        variant="secondary"
        size="sm"
        className="w-full text-xs"
        disabled={busy || !selected || !gateComplete}
        onClick={async () => {
          if (!selected) return;
          // Defense-in-depth: the disabled button already blocks submission,
          // but if a user keyboard-activates while focus is on the button we
          // still want an explicit guard + toast.
          if (!gateComplete) {
            toast.error('Please confirm your age and accept the Terms to continue.');
            return;
          }
          await onPlay(selected, gate);
        }}
      >
        {busy ? (
          <Loader2 className="w-3 h-3 mr-1 animate-spin" />
        ) : (
          <Ghost className="w-3 h-3 mr-1" />
        )}
        Play as Guest
      </Button>
      {!selected ? (
        <p className="text-[10px] text-muted-foreground text-center">
          Select your country to join your regional server
        </p>
      ) : !gateComplete ? (
        <p className="text-[10px] text-slate-500 text-center">
          You must confirm both to continue
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// AuthGate — loading skeleton → AuthScreen
// ---------------------------------------------------------------------------
export default function AuthGate() {
  const { loading, banned } = useAuth();

  // FORCE DARK MODE on the login page. The theme-init script in layout.tsx
  // may have applied 'light' class to <html> based on the user's saved
  // Settings preference. That makes the login page render with golden
  // background + white cards — unreadable. This effect forces <html> to
  // 'dark' while AuthGate is mounted. When the user logs in + the
  // dashboard mounts, getSettings() re-applies the correct theme.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('dark');
    root.classList.remove('light');
    return () => {
      // On unmount (user logged in), re-apply the user's saved theme
      // so the dashboard respects their preference
      try {
        const s = localStorage.getItem('va.settings.v1');
        if (s) {
          const p = JSON.parse(s);
          if (p.theme === 'light') {
            root.classList.add('light');
            root.classList.remove('dark');
          }
        }
      } catch { /* keep dark */ }
    };
  }, []);

  if (loading) {
    return (
      <div className="dark min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
          <p className="text-sm text-muted-foreground">Loading arena…</p>
        </div>
      </div>
    );
  }
  // Audit U10: banned accounts get an explicit notice instead of being
  // silently dropped back to the sign-in screen with no explanation.
  if (banned) {
    return (
      <div className="dark min-h-screen flex items-center justify-center px-4">
        <div className="w-full max-w-sm rounded-xl border border-red-500/30 bg-red-500/5 p-6 text-center space-y-3">
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/30">
            <Skull className="w-5 h-5 text-red-400" />
          </div>
          <h1 className="text-lg font-bold text-red-400">Account Banned</h1>
          <p className="text-sm text-muted-foreground">
            This account has been suspended for violating the arena rules. If you believe this is a
            mistake, contact support with your player tag.
          </p>
          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('NaagMoney — Ban Appeal')}`}
            className="inline-block text-xs font-bold text-red-300 hover:text-red-200 underline underline-offset-2"
          >
            {SUPPORT_EMAIL}
          </a>
        </div>
      </div>
    );
  }
  return <AuthScreen />;
}

// ---------------------------------------------------------------------------
// AuthScreen — main auth page with all tabs, social buttons, forgot password
// ---------------------------------------------------------------------------

// Maps the machine-readable error codes from POST /api/auth/apple to friendly
// inline strings. Mirrors the codes returned by handleOAuthLogin (lib/oauth-account.ts)
// plus the native-token-specific codes from src/app/api/auth/apple/route.ts.
const APPLE_NATIVE_ERR_MESSAGES: Record<string, string> = {
  // Native-token verification failures:
  invalid_body: 'Malformed request — please try again.',
  missing_identity_token_or_user: 'Sign in with Apple did not return credentials. Please try again.',
  invalid_identity_token: 'Apple could not verify your identity. Please try again or use email.',
  sub_user_mismatch: 'Sign in with Apple credentials did not match — refusing to sign you in.',
  // Account-side failures (shared with web flow):
  account_banned: 'This account is banned. Contact support if you believe this is an error.',
  email_unverified: 'Apple has not verified your email — use a verified Apple ID or sign in via email.',
  account_already_linked: 'An account with this email already exists under a different sign-in method.',
  account_error: 'Could not complete Apple sign-in. Please try again or use email.',
};

function AuthScreen() {
  const { refresh } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotOpen, setForgotOpen] = useState(false);
  // Issues 3+4: when the login route returns confirmTakeover (account is
  // active on another device), show a "take over?" dialog before proceeding.
  const [takeoverPrompt, setTakeoverPrompt] = useState<{ path: string; body: any; message?: string } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  // Per-tab error handling — clear error when switching tabs
  function handleTabChange(value: string) {
    setError(null);
  }

  async function callApi(path: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Something went wrong.');
        return false;
      }
      // Concurrent-login prevention: the account has an active session on
      // another device. Show the "take over?" dialog instead of logging in.
      // The user confirms → callApi is re-called with forceTakeover: true →
      // the login route bumps tokenVersion (invalidates the other device).
      if (data.confirmTakeover) {
        setTakeoverPrompt({ path, body, message: data.message });
        return false;
      }
      await refresh();
      return true;
    } catch {
      setError('Network error. Please try again.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  // P1-SIWA-ADMOBIDS audit fix (risk #8): on iOS native, Sign in with Apple
  // MUST go through ASAuthorizationAppleIDRequest (not the web OAuth flow).
  // The web flow satisfies the letter of Apple 4.8 (SIWA is present alongside
  // Google/Facebook) but reviewers RFI for the native button — wired here.
  //
  // Flow:
  //   • iOS native → nativeSignInWithApple() → POST /api/auth/apple with the
  //     verified Apple identityToken + userIdentifier. No browser handoff.
  //   • Web + Android → fall through to the existing web OAuth flow
  //     (appleid.apple.com/auth/authorize → /api/auth/social-callback).
  async function handleAppleLogin() {
    setError(null);
    if (!nativeAppleSignInAvailable()) {
      // Web + Android fallback — preserves the existing web OAuth flow that
      // was already wired for Apple. iOS native also lands here if the plugin
      // failed to register (it would never happen post-cap-sync, but we don't
      // want a hard crash if it does).
      return handleSocialLogin('apple');
    }
    setBusy(true);
    try {
      const cred = await nativeSignInWithApple();
      const name = appleDisplayName(cred.givenName, cred.familyName) ?? undefined;
      const res = await fetch(apiUrl('/api/auth/apple'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identityToken: cred.identityToken,
          userIdentifier: cred.userIdentifier,
          name,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string };
      if (!res.ok || !data.ok) {
        const friendly = APPLE_NATIVE_ERR_MESSAGES[data.error ?? ''] ?? 'Sign in with Apple failed. Try again or use email.';
        setError(friendly);
        return;
      }
      await refresh();
      toast.success('Signed in with Apple');
    } catch (e) {
      // The native plugin rejects with ASAuthorizationError.cancelled when the
      // user taps Cancel — that's a non-error, don't surface it.
      const msg = e instanceof Error ? e.message : String(e);
      if (/cancel/i.test(msg)) {
        return;
      }
      console.error('[auth-gate] native Apple sign-in error:', e);
      setError('Sign in with Apple is unavailable on this device. Try email or guest play.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSocialLogin(provider: string) {
    setError(null);
    // Pass referral code (if any) via URL param so it survives the OAuth
    // redirect. The social-login route stores it in a server-side cookie
    // that the callback route reads after Google/Facebook redirect back.
    const refParam = typeof document !== 'undefined'
      ? (document.cookie.match(/(?:^|;\s*)va_referral=([^;]+)/) || [])[1]
      : undefined;
    const refSuffix = refParam ? `&ref=${encodeURIComponent(refParam)}` : '';
    const url = `/api/auth/social-login?provider=${provider}${refSuffix}`;
    try {
      // AUDIT-FIX: the route 302s to the OAuth provider when configured, but
      // returns JSON when the provider has no credentials. Navigating directly
      // used to paint raw JSON on screen. Probe first: an opaque redirect means
      // configured (real navigation), JSON means show a friendly inline error.
      const res = await fetch(url, { redirect: 'manual' });
      if (res.type === 'opaqueredirect' || res.status === 302 || res.status === 0) {
        window.location.href = url;
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(
        data?.notConfigured
          ? `${provider.charAt(0).toUpperCase() + provider.slice(1)} sign-in isn't set up yet — use email or guest play for now.`
          : data?.error || 'Social sign-in is unavailable right now.',
      );
    } catch {
      setError('Network error. Please try again.');
    }
  }

  // ── Intro Video Overlay (plays every visit, skippable after 3s) ──
  //
  // The <video> is ALWAYS muted. An unmuted HTMLMediaElement triggers the
  // mobile "now playing" media notification (Spotify-style lock-screen card
  // with a seek bar + duration) — the same root cause as the theme music.
  // The audio track is instead played through Web Audio API via
  // playIntroAudio() (decode AudioBuffer → one-shot BufferSourceNode),
  // which does NOT trigger MediaSession. So the intro has sound on every
  // platform WITHOUT any media notification.
  //  - introSoundOn: whether the user has enabled sound (tapped the button
  //    or auto-played on native). Controls the "Tap for sound" button.
  // Skip intro if URL has ?skip_intro=1 (e.g. "← NaagMoney" link on content pages).
  // BUT: if this is an OAuth redirect (?oauth=success or ?oauth_error=...),
  // IGNORE skip_intro — it's stale from a previous logout that leaked into
  // the redirect URL. OAuth redirect = user just logged in = show the intro.
  const [showIntro, setShowIntro] = useState(() => {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.search);
    if (params.has('oauth') || params.has('oauth_error')) {
      return true; // OAuth redirect — always show intro, ignore stale skip_intro
    }
    const skip = params.has('skip_intro');
    // FIX URL: clean the URL bar after reading skip_intro — removes the
    // ?skip_intro=1 query param so the URL shows clean https://naagmoney.com/
    // This is cosmetic (canonical tag already handles SEO) but looks more
    // professional + prevents users from sharing a URL with skip_intro.
    if (skip && params.size === 1) {
      try { window.history.replaceState(null, '', window.location.pathname); } catch {}
    }
    return !skip;
  });
  const [canSkip, setCanSkip] = useState(false);
  const [introSoundOn, setIntroSoundOn] = useState(() => {
    // In PWA/App: sound auto-plays (no "Unmute" button needed).
    // On web: button shows (autoplay policy requires user gesture).
    if (typeof window === 'undefined') return false;
    const isPWA = window.matchMedia('(display-mode: fullscreen)').matches ||
                  window.matchMedia('(display-mode: standalone)').matches ||
                  window.matchMedia('(display-mode: minimal-ui)').matches;
    const isCapacitor = 'Capacitor' in window &&
      (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    return isPWA || isCapacitor; // PWA/App → sound on immediately (no button)
  });
  const [musicOn, setMusicOn] = useState(() => getSettings().music);
  // Whether the app is running inside a Capacitor native wrapper (iOS /
  // Android app). Set on mount; used to hide the "Download on the App
  // Store / Get it on Google Play" badges (a native-app user already HAS
  // the app — no point showing download links). Defaults to false so the
  // badges render on web (the common case); the intro overlay covers the
  // first paint on native so the brief flash before the effect runs is
  // never visible.
  const [isNative, setIsNative] = useState(false);
  const introVideoRef = useRef<HTMLVideoElement>(null);
  const introSkippedRef = useRef(false);

  const toggleMusic = () => {
    const next = !getSettings().music;
    updateSettings({ music: next });
    setMusicOn(next);
    // Actually start/stop the music immediately — not just save the setting.
    // Without this, the toggle is "dumb" on the login page (initAudio hasn't
    // run yet, so subscribeSettings isn't registered, so syncMusic isn't
    // called). unlockAudio resumes the AudioContext + calls syncMusic, which
    // reads the updated setting and starts/stops the theme track immediately.
    unlockAudio();
  };

  // Detect native app (Capacitor). Also used by the intro-audio auto-play
  // path below + the download-badges conditional render.
  useEffect(() => {
    const native =
      typeof window !== 'undefined' &&
      'Capacitor' in window &&
      (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    setIsNative(!!native);
  }, []);

  // REFERRAL: capture ?ref=CODE from the URL + store it in a cookie so the
  // social-callback route can read it after Google/Facebook OAuth redirect.
  // The cookie lasts 30 days (covers the OAuth round-trip + user coming back
  // later to register). Also pre-fills the referral code field in the
  // registration form so email/password users see it automatically.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref');
    if (ref) {
      // Store in cookie for server-side OAuth callback
      document.cookie = `va_referral=${encodeURIComponent(ref)}; path=/; max-age=${30 * 24 * 60 * 60}; SameSite=Lax`;
      // Clean the URL (remove ?ref= so it doesn't get shared/leaked)
      const newUrl = window.location.pathname + window.location.hash;
      window.history.replaceState(null, '', newUrl);
    }
  }, []);

  // Detect native app (Capacitor) — native webviews may allow autoplay-
  // with-sound. Attempt to auto-start the intro audio; if the AudioContext
  // is blocked (iOS WKWebView needs a gesture), the "Tap for sound" button
  // stays visible so the user can start it.
  // A/V SYNC: pass the video's currentTime as the offset so the audio
  // starts at the exact position the video is at — no drift.
  // WEB: also attempt auto-start. Chrome allows autoplay if the user has
  // interacted with the domain before (e.g., clicked "Play Now"). If
  // blocked, playIntroAudio returns false → button shows as fallback.
  useEffect(() => {
    preloadIntroAudio(); // kick off the decode NOW so playback is instant
    // CRITICAL: Only auto-start intro audio if showIntro is true.
    // If showIntro=false (skip_intro in URL from logout/intro-already-played),
    // do NOT auto-start intro audio or music. This prevents:
    // - Intro audio playing after IntroVideo ends (AuthGate remounts)
    // - Intro audio + music playing on logout
    if (!showIntro) return;
    // Set musicOverride BEFORE playIntroAudio so syncMusic() (called by
    // unlockAudio on any click) can start music even if playIntroAudio fails
    // (e.g., context suspended). Previously setMusicOverride was inside the
    // .then() callback — if playIntroAudio failed, musicOverride was never
    // set, and music never started.
    setMusicOverride(true);
    let cancelled = false;
    const raf = requestAnimationFrame(() => {
      const offset = introVideoRef.current?.currentTime ?? 0;
      playIntroAudio(offset).then((started) => {
        if (!cancelled && started) {
          // If user already skipped/intro ended while we were loading, stop immediately
          if (introSkippedRef.current) {
            stopIntroAudio();
            return;
          }
          setIntroSoundOn(true);
          if (getSettings().music) {
            startMusic();
            duckMusic();
          }
        }
      });
    });
    return () => { cancelled = true; cancelAnimationFrame(raf); };
  }, [showIntro]);

  // Stop the intro audio when the tab is hidden / app is backgrounded.
  // NOTE: Do NOT call stopMusic() here — that sets musicWanted=false, which
  // prevents music from restarting when the tab returns. The audio.ts
  // visibilitychange handler (in initAudio) already handles music stop/restart
  // via stopMusicNode() (keeps musicWanted=true) + syncMusic() on return.
  // Previously this called stopMusic() which caused "music doesn't play when
  // I return to the tab" because musicWanted was set to false.
  useEffect(() => {
    const onVis = () => { if (document.hidden) stopIntroAudio(); };
    const onHide = () => stopIntroAudio();
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onHide);
    };
  }, []);

  // Active video autoplay initiation: explicitly trigger v.play() on mount and buffer events
  useEffect(() => {
    if (!showIntro) return;
    const v = introVideoRef.current;
    if (!v) return;
    v.muted = true;
    v.defaultMuted = true;

    const startPlay = () => {
      const p = v.play();
      if (p !== undefined) {
        p.catch(() => {
          // If browser requires user interaction first, the prominent overlay button handles it
        });
      }
    };

    startPlay();
    v.addEventListener('canplay', startPlay, { once: true });
    v.addEventListener('loadeddata', startPlay, { once: true });

    return () => {
      v.removeEventListener('canplay', startPlay);
      v.removeEventListener('loadeddata', startPlay);
    };
  }, [showIntro]);

  // Enable skip after 2s + fallback only if the video genuinely fails to load after 22s.
  // (was 15s for the old 9s video; now 22s for the new 16s video + 6s buffer)
  useEffect(() => {
    if (!showIntro) return;
    const skipTimer = setTimeout(() => setCanSkip(true), 2000);
    const fallback = setTimeout(() => {
      const v = introVideoRef.current;
      if (v && v.readyState < 2 && !introSkippedRef.current) handleIntroSkip();
    }, 22000);
    return () => { clearTimeout(skipTimer); clearTimeout(fallback); };
  }, [showIntro]);

  const handleIntroEnd = () => {
    if (introSkippedRef.current) return;
    introSkippedRef.current = true;
    setShowIntro(false);
    stopIntroAudio();
    // Mark web intro as played so the logged-in IntroVideo in page.tsx is
    // SKIPPED after login. This prevents the DOUBLE INTRO bug:
    //   AuthGate intro → login → logged-in intro → dashboard (WRONG)
    //   AuthGate intro → login → dashboard (CORRECT)
    // Without this flag, both intros play after Google auth, and the
    // second intro's startMusic/unlockAudio/syncMusic chain can restart
    // the theme music from position 0 (race condition with musicAllowed).
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('web_intro_played', '1');
    }
    // DO NOT clear musicOverride here — the user isn't logged in yet, so
    // musicAllowed is false. If we clear the override, syncMusic() will
    // stop the music. Keep the override active until the user logs in
    // (setMusicAllowed(true) in page.tsx) or logs out / closes the tab.
    // unduckMusic() is called by stopIntroAudio() above.
    const v = introVideoRef.current;
    if (v) {
      v.pause();
      v.currentTime = 0;
    }
    unlockAudio();
  };

  const handleIntroSkip = () => {
    handleIntroEnd();
  };

  const handleUnmuteAndStart = () => {
    setIntroSoundOn(true);
    unlockAudio();
    setMusicOverride(true);
    const v = introVideoRef.current;
    const offset = v?.currentTime ?? 0;
    // Start music AFTER playIntroAudio resolves (context is definitely running)
    playIntroAudio(offset).then((started) => {
      if (started && getSettings().music) {
        startMusic();
        duckMusic();
      }
    });
  };

  if (showIntro) {
    return (
      <div
        onClick={handleUnmuteAndStart}
        className="fixed inset-0 z-[9999] bg-black flex items-center justify-center overflow-hidden cursor-pointer select-none"
      >
        {/* Intro video initialized with muted attribute to guarantee 100% browser autoplay compliance */}
        <video
          ref={introVideoRef}
          src="/intro.mp4"
          autoPlay
          muted
          playsInline
          preload="auto"
          onEnded={handleIntroEnd}
          onError={handleIntroEnd}
          className="w-full h-full object-contain"
        />

        {/* Prominent landing screen overlay button / "Unmute & Enter Game" trigger */}
        {!introSoundOn && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/40 backdrop-blur-[2px] transition-all duration-300">
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleUnmuteAndStart();
              }}
              className="group relative flex items-center gap-3 px-7 py-3.5 sm:px-9 sm:py-4 rounded-full bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-600 text-slate-950 font-black text-sm sm:text-base tracking-wider uppercase shadow-[0_0_35px_rgba(245,158,11,0.6)] hover:shadow-[0_0_55px_rgba(245,158,11,0.9)] hover:scale-105 active:scale-95 transition-all duration-300 pointer-events-auto border-2 border-yellow-300"
            >
              <span className="text-xl sm:text-2xl animate-bounce">🔊</span>
              <span className="drop-shadow-sm font-sans">Unmute &amp; Enter Game</span>
            </button>
            <p className="mt-3.5 text-xs sm:text-sm text-yellow-200/90 font-mono tracking-widest uppercase animate-pulse">
              Tap anywhere to play with sound
            </p>
          </div>
        )}

        {/* Skip button — enables after timer or immediately */}
        {canSkip && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              handleIntroSkip();
            }}
            className="absolute bottom-6 right-6 bg-black/75 hover:bg-black/95 backdrop-blur-md border border-white/20 hover:border-yellow-400/50 rounded-full px-5 py-2.5 text-white/90 hover:text-white text-sm font-mono pointer-events-auto transition-all shadow-xl"
          >
            Skip ✕
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="dark min-h-dvh flex items-center justify-center px-3 py-0 bg-black pt-5">
      {/* Music toggle — top-right corner of the login page. Quick access
          without logging in + finding Settings. Same setting as the
          Settings modal (persists in localStorage). */}
      <button
        onClick={toggleMusic}
        className="absolute top-3 right-3 z-30 w-9 h-9 rounded-full bg-white/5 border border-white/10 hover:bg-white/10 flex items-center justify-center text-white/70 hover:text-white transition-colors"
        aria-label={musicOn ? 'Turn music off' : 'Turn music on'}
        title={musicOn ? 'Music on — click to mute' : 'Music off — click to unmute'}
      >
        {musicOn ? '🔊' : '🔇'}
      </button>
      <div className="w-full max-w-sm space-y-0.5">
        {/* Logo / Title — replaced the icon + text + tagline with a single
            logo image (golden cobra with crown + NAAGMONEY text + tagline).
            Login page ONLY — the dashboard header keeps the Naag [Money] badge.
            Login page background is pure black (bg-black) to match the logo's
            solid black background — seamless blend, no visible edge.
            pt-5 pushes the logo down so the crown doesn't touch the browser tab. */}
        <div className="text-center space-y-0">
          <img src="/login-logo.jpeg?v=2" alt="NaagMoney — Harvest. Hunt. Playoff." className="w-full max-w-[220px] sm:max-w-[260px] mx-auto rounded-lg" />
          <p className="text-[11px] text-muted-foreground/70 font-mono" style={{ marginTop: '-2px' }}>A Global Championship Snake Arena</p>
        </div>

        <Card className="border-primary/20 bg-card/80 backdrop-blur py-1 gap-0.5">
          <CardHeader className="px-3 pb-0 gap-1">
            <CardTitle className="text-xs">Enter the arena</CardTitle>
            <CardDescription className="text-[11px]">Sign in or create an account to play.</CardDescription>
          </CardHeader>
          <CardContent className="px-3">
            <Tabs defaultValue="login" className="w-full gap-0.5" onValueChange={handleTabChange}>
              <TabsList className="grid w-full grid-cols-2 h-7">
                <TabsTrigger value="login">
                  <LogIn className="w-3 h-3 mr-1" />
                  <span className="text-xs">Login</span>
                </TabsTrigger>
                <TabsTrigger value="register">
                  <UserPlus className="w-3 h-3 mr-1" />
                  <span className="text-xs">Register</span>
                </TabsTrigger>
              </TabsList>

              <TabsContent value="login" className="mt-1">
                <LoginForm busy={busy} error={error} onSubmit={callApi} onForgotPassword={() => { setError(null); setForgotOpen(true); }} />
              </TabsContent>

              <TabsContent value="register" className="mt-0">
                <RegisterForm busy={busy} error={error} onSubmit={callApi} />
              </TabsContent>
            </Tabs>

            {/* Divider */}
            <div className="relative my-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-card px-2 text-[11px] text-muted-foreground">or continue with</span>
              </div>
            </div>

            {/* Social Login Buttons */}
            <div className="grid grid-cols-3 gap-1.5">
              <Button
                variant="outline"
                className="w-full text-[11px] h-7"
                disabled={busy}
                onClick={() => handleSocialLogin('google')}
              >
                {busy ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : (
                  <svg className="w-3 h-3 mr-1" viewBox="0 0 24 24">
                    <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4"/>
                    <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                    <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                    <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                  </svg>
                )}
                Google
              </Button>
              <Button
                variant="outline"
                className="w-full text-[11px] h-7"
                disabled={busy}
                onClick={() => handleSocialLogin('facebook')}
              >
                {busy ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : (
                  <svg className="w-3 h-3 mr-1" viewBox="0 0 24 24" fill="#1877F2">
                    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                  </svg>
                )}
                Facebook
              </Button>
              <Button
                variant="outline"
                className="w-full text-[11px] h-7"
                disabled={busy}
                onClick={() => toast.info('Sign in with Apple is coming soon. Please use Google or email/password for now.')}
                aria-label="Sign in with Apple"
              >
                {busy ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : (
                  <svg className="w-3 h-3 mr-1" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/>
                  </svg>
                )}
                Apple
              </Button>
            </div>

            {/* Divider */}
            <div className="relative my-1">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center">
                <span className="bg-card px-2 text-[11px] text-muted-foreground">or</span>
              </div>
            </div>

            {/* Guest Play */}
            <GuestPlaySection busy={busy} onPlay={async (country, gate) => {
  const ok = await callApi('/api/auth/guest', {
    country,
    ageConfirmed: gate.age,
    termsAccepted: gate.terms,
  });
  return ok;
}} />

            {/* Bottom info */}
            <div className="mt-0 space-y-0">
              <p className="text-[11px] text-muted-foreground text-center">
                <Zap className="w-3 h-3 inline mr-1" />
                Guests get 150 starter chips. A guest account lives only on this device — register (or upgrade later in Profile) to make your career permanent.
              </p>

              {/* Bottom links: Rules & Guide + Privacy Policy */}
              <div className="text-center flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setRulesOpen(true)}
                  className="inline-flex items-center gap-1 text-[11px] text-primary hover:text-primary/80 underline-offset-2 hover:underline cursor-pointer"
                >
                  <BookOpen className="w-3 h-3" />
                  View Rules &amp; Guide
                </button>
                <span className="text-[11px] text-border">·</span>
                <a
                  href="/privacy"
                  className="text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                >
                  Privacy Policy
                </a>
                <span className="text-[11px] text-border">·</span>
                <a
                  href="/terms"
                  className="text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                >
                  Terms
                </a>
                <span className="text-[11px] text-border">·</span>
                <a
                  href="/about"
                  className="text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                >
                  About
                </a>
                <span className="text-[11px] text-border">·</span>
                <a
                  href="/contact"
                  className="text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                >
                  Contact
                </a>
              </div>
              <p className="text-center text-[10px] text-muted-foreground/60 pt-1">&copy; 2026 NaagMoney. All Rights Reserved.</p>

              {/* Download badges — App Store + Google Play. Only on web
                  (hidden inside the native apps — a native user already
                  has the app). Apps are NOT published yet — clicking either
                  badge shows a "coming soon" toast instead of following the
                  link, so users aren't sent to a broken App Store / Play
                  Store URL. Once the apps are live, remove the onClick
                  interceptors below. */}
              {!isNative && (APP_STORE_URL || GOOGLE_PLAY_URL) && (
                <div className="flex items-center justify-center gap-2 pt-2">
                  {APP_STORE_URL && (
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); toast.info('The NaagMoney iOS app is coming soon. Please play on the web for now.'); }}
                      className="inline-flex items-center gap-2 bg-black hover:bg-black/80 text-white rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
                      aria-label="Download on the App Store"
                    >
                      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-white" aria-hidden="true">
                        <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.09 2.47-1.35.03-1.79-.79-3.34-.79-1.55 0-2.03.77-3.33.82-1.35.05-2.38-1.39-3.22-2.63-1.72-2.51-3.03-7.1-1.27-10.21.88-1.54 2.45-2.51 4.14-2.54 1.31-.03 2.54.88 3.34.88.8 0 2.28-1.09 3.84-.93.65.03 2.49.26 3.67 1.97-.09.06-2.19 1.28-2.17 3.84.02 3.05 2.68 4.16 2.71 4.17-.02.07-.43 1.49-1.44 2.95M12.36 2.55c.73-.84 1.94-1.4 2.95-1.36.13 1.05-.38 2.1-.99 2.86-.71.85-1.85 1.42-2.96 1.34-.15-1.03.41-2.07 1-2.84"/>
                      </svg>
                      <span className="flex flex-col leading-none">
                        <span className="text-[8px] opacity-80">Download on the</span>
                        <span className="text-[11px] font-semibold">App Store</span>
                      </span>
                    </button>
                  )}
                  {GOOGLE_PLAY_URL && (
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); toast.info('The NaagMoney Android app is coming soon. Please play on the web for now.'); }}
                      className="inline-flex items-center gap-2 bg-black hover:bg-black/80 text-white rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
                      aria-label="Get it on Google Play"
                    >
                      <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                        <path d="M3.609 1.814L13.792 12 3.61 22.186a.996.996 0 0 1-.61-.92V2.734a1 1 0 0 1 .609-.92" fill="#EA4335"/>
                        <path d="M16.934 10.404l-3.142 1.596 2.98 2.98 3.602-2.05a1 1 0 0 0 0-1.764z" fill="#0F9D58"/>
                        <path d="M3.609 22.186L13.792 12l-3.187-3.187-6.996 3.987v9.466a.996.996 0 0 0 .61.92z" fill="#FFCD42"/>
                        <path d="M3.609 1.814a1 1 0 0 0-.61.92v9.466l7.606-4.337z" fill="#4285F5"/>
                        <path d="M16.934 10.404l3.438-1.958a1 1 0 0 0-.005-1.76l-2.198-1.25a1 1 0 0 0-1.003.001L13.792 6.813z" fill="#4285F4"/>
                      </svg>
                      <span className="flex flex-col leading-none">
                        <span className="text-[8px] opacity-80">GET IT ON</span>
                        <span className="text-[11px] font-semibold">Google Play</span>
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Game Rules Modal */}
        <GameRulesModal isOpen={rulesOpen} onClose={() => setRulesOpen(false)} />

        {/* Forgot Password Modal */}
        <Dialog open={forgotOpen} onOpenChange={(open) => { setForgotOpen(open); setError(null); }}>
          <DialogContent className="bg-card border-border max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-primary" />
                Reset Password
              </DialogTitle>
              <DialogDescription className="text-xs">
                Enter your email and we&apos;ll send you a password reset link.
              </DialogDescription>
            </DialogHeader>
            <ForgotPasswordForm
              busy={busy}
              error={error}
              onSuccess={() => {
                setForgotOpen(false);
                setError(null);
              }}
            />
          </DialogContent>
        </Dialog>

        {/* Issues 3+4: concurrent-login "take over?" dialog. Shown when the
            login route returns confirmTakeover (account is active on another
            device). The user confirms → re-submit with forceTakeover: true →
            the other device is logged out + gets a friendly toast. */}
        <Dialog open={!!takeoverPrompt} onOpenChange={(open) => { if (!open) setTakeoverPrompt(null); }}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>Account already logged in</DialogTitle>
              <DialogDescription>
                {takeoverPrompt?.message || 'This account is already logged in on another device. Taking over will log out the other device.'}
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2 mt-2">
              <Button
                className="flex-1"
                disabled={busy}
                onClick={async () => {
                  const p = takeoverPrompt;
                  setTakeoverPrompt(null);
                  if (p) await callApi(p.path, { ...p.body, forceTakeover: true });
                }}
              >
                {busy && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Take over
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => setTakeoverPrompt(null)}
              >
                Cancel
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// LoginForm
// ---------------------------------------------------------------------------
function LoginForm({
  busy,
  error,
  onSubmit,
  onForgotPassword,
}: {
  busy: boolean;
  error: string | null;
  onSubmit: (path: string, body: unknown) => Promise<boolean>;
  onForgotPassword: () => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        await onSubmit('/api/auth/login', { email, password, remember });
      }}
      className="space-y-1.5"
    >
      <div className="space-y-1">
        <Label htmlFor="l-email" className="text-xs">Email</Label>
        <div className="relative">
          <Mail className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
          <Input
            id="l-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="your@email.com"
            className="pl-7 text-xs h-6"
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="l-pass" className="text-xs">Password</Label>
        <div className="relative">
          <KeyRound className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
          <Input
            id="l-pass"
            type={showPassword ? 'text' : 'password'}
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="pl-7 pr-8 text-xs h-6"
          />
          <button
            type="button"
            tabIndex={-1}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Remember me */}
      <div className="flex items-center gap-1.5">
        <input
          type="checkbox"
          id="l-remember"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
          className="rounded border-border"
        />
        <Label htmlFor="l-remember" className="text-[11px] text-muted-foreground cursor-pointer" title="Unchecked, you stay signed in for 7 days on this device">
          Remember me (30 days)
        </Label>
      </div>

      {error && <p className="text-xs text-destructive flex items-center gap-1"><Shield className="w-3 h-3" /> {error}</p>}

      <Button type="submit" size="sm" className="w-full text-xs" disabled={busy}>
        {busy && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
        Login
      </Button>

      {/* Cross-links */}
      <div className="flex justify-between items-center">
        <button
          type="button"
          className="text-[11px] text-primary hover:text-primary/80 underline-offset-2 hover:underline cursor-pointer"
          onClick={() => {
            // Switch to register tab
            const tabList = document.querySelector('[role="tablist"]');
            if (tabList) {
              const registerTab = tabList.querySelectorAll('[role="tab"]')[1] as HTMLElement;
              registerTab?.click();
            }
          }}
        >
          Don&apos;t have an account? <span className="font-semibold">Register</span>
        </button>
        <button
          type="button"
          className="text-[11px] text-primary hover:text-primary/80 underline-offset-2 hover:underline cursor-pointer"
          onClick={onForgotPassword}
        >
          Forgot Password?
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// RegisterForm
// ---------------------------------------------------------------------------
function RegisterForm({
  busy,
  error,
  onSubmit,
}: {
  busy: boolean;
  error: string | null;
  onSubmit: (path: string, body: unknown) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pin, setPin] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [confirmError, setConfirmError] = useState('');
  const [country, setCountry] = useState('');
  const [countryError, setCountryError] = useState('');
  // P0-AGE-GATE: 13+ age + Terms/Privacy acceptance required before
  // any account is created. Required for App Store (4.8), Play Families,
  // and GDPR Art. 8 (information-society services for children).
  const [gate, setGate] = useState<AgeGateValue>({ age: false, terms: false });
  const gateComplete = ageGateComplete(gate);

  const strength = getPasswordStrength(password);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    // FIX U3: surface mismatch via React state — the old code wrote textContent
    // into a `hidden` span, so the error was never visible and the form
    // silently did nothing.
    if (password !== confirmPassword) {
      setConfirmError('Passwords do not match.');
      return;
    }
    setConfirmError('');
    // Country is required: it decides your regional server. Without an
    // explicit choice, the server would silently fall back to a GeoIP guess
    // (or 'US') when detection is unavailable.
    if (!country) {
      setCountryError('Please select your country — it decides your regional server.');
      return;
    }
    setCountryError('');
    // P0-AGE-GATE: defense-in-depth guard. The submit button is also
    // disabled when the gate is incomplete, but this explicit check
    // protects against any future path that submits the form without
    // going through the button (e.g. Enter key on a focused field).
    if (!gateComplete) {
      toast.error('Please confirm your age and accept the Terms to continue.');
      return;
    }
    onSubmit('/api/auth/register', {
      name,
      email,
      password,
      pin,
      country,
      referralCode: referralCode.trim() || undefined,
      ageConfirmed: gate.age,
      termsAccepted: gate.terms,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-0.5">
      <div className="space-y-1">
        <Label htmlFor="r-name" className="text-xs">Display name (up to 20 chars)</Label>
        <Input id="r-name" required minLength={2} maxLength={20} value={name} onChange={(e) => setName(e.target.value)} placeholder="ViperStrike" className="text-xs h-6" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="r-email" className="text-xs">Email</Label>
        <div className="relative">
          <Mail className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
          <Input
            id="r-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="your@email.com"
            className="pl-7 text-xs h-6"
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="r-pass" className="text-xs">Password (min 6 chars)</Label>
        <div className="relative">
          <KeyRound className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
          <Input
            id="r-pass"
            type={showPassword ? 'text' : 'password'}
            required
            minLength={6}
            autoComplete="new-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              // AUDIT-FIX: clear the mismatch error reactively once fields agree
              // (was: only cleared on resubmit).
              if (confirmError && confirmPassword && confirmPassword === e.target.value) setConfirmError('');
            }}
            placeholder="••••••••"
            className="pl-7 pr-8 text-xs h-6"
          />
          <button
            type="button"
            tabIndex={-1}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            onClick={() => setShowPassword(!showPassword)}
          >
            {showPassword ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          </button>
        </div>
        {/* Password strength indicator */}
        {password.length > 0 && (
          <div className="space-y-0.5">
            <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
              <div className={`h-full ${strength.color} ${strength.width} rounded-full transition-all duration-300`} />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Strength: <span className={strength.score >= 3 ? 'text-emerald-500' : strength.score >= 2 ? 'text-yellow-500' : 'text-red-500'}>{strength.label}</span>
            </p>
          </div>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor="r-confirm" className="text-xs">Confirm Password</Label>
        <div className="relative">
          <KeyRound className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
          <Input
            id="r-confirm"
            type={showConfirm ? 'text' : 'password'}
            required
            minLength={6}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => {
              const v = e.target.value;
              setConfirmPassword(v);
              // AUDIT-FIX: clear via React state when the fields now match.
              // The old DOM textContent hack mutated the SERVER-error <p> and
              // never cleared this state.
              if (confirmError && v === password) setConfirmError('');
            }}
            placeholder="••••••••"
            className="pl-7 pr-8 text-xs h-6"
          />
          <button
            type="button"
            tabIndex={-1}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
            onClick={() => setShowConfirm(!showConfirm)}
          >
            {showConfirm ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          </button>
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="r-pin" className="text-xs">Security PIN (6 digits, optional)</Label>
        <Input
          id="r-pin"
          type="text"
          inputMode="numeric"
          maxLength={6}
          pattern="[0-9]{0,6}"
          autoComplete="off"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          placeholder="e.g. 123456"
          className="text-xs h-6"
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor="r-referral" className="text-xs">Referral Code (optional)</Label>
        <Input
          id="r-referral"
          type="text"
          maxLength={12}
          autoComplete="off"
          value={referralCode}
          onChange={(e) => setReferralCode(e.target.value.toUpperCase().trim())}
          placeholder="e.g. VIPER-A7X2"
          className="text-xs h-6 font-mono"
        />
        <p className="text-[11px] text-muted-foreground">Enter a friend&apos;s code — you both earn 2,500 chips after you play 5 matches!</p>
      </div>
      <div className="space-y-1">
        <CountryPicker selected={country} onSelect={(code) => { setCountry(code); if (code) setCountryError(''); }} label="Select your country" requiredMark allowClear showRegionBadge />
        {countryError && (
          <p className="text-xs text-destructive flex items-center gap-1">
            <Shield className="w-3 h-3 shrink-0" /> {countryError}
          </p>
        )}
      </div>

      {error && (
        <p className="text-xs text-destructive flex items-center gap-1" data-register-error>
          <Shield className="w-3 h-3 shrink-0" /> {error}
        </p>
      )}
      {!error && confirmError && (
        <p className="text-xs text-destructive flex items-center gap-1">
          <Shield className="w-3 h-3 shrink-0" /> {confirmError}
        </p>
      )}

      {/* P0-AGE-GATE: 13+ confirmation + Terms/Privacy acceptance. */}
      <AgeGate value={gate} onChange={setGate} idPrefix="rg" />

      <Button type="submit" size="sm" className="w-full text-xs" disabled={busy || !gateComplete}>
        {busy && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
        Create Account
      </Button>
      {!gateComplete && (
        <p className="text-[10px] text-slate-500 text-center">
          You must confirm both to continue
        </p>
      )}

      {/* Cross-link to login */}
      <div className="flex justify-center">
        <button
          type="button"
          className="text-[11px] text-primary hover:text-primary/80 underline-offset-2 hover:underline cursor-pointer"
          onClick={() => {
            const tabList = document.querySelector('[role="tablist"]');
            if (tabList) {
              const loginTab = tabList.querySelectorAll('[role="tab"]')[0] as HTMLElement;
              loginTab?.click();
            }
          }}
        >
          Already have an account? <span className="font-semibold">Login</span>
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------
// ForgotPasswordForm (used inside the Dialog)
// ---------------------------------------------------------------------------
function ForgotPasswordForm({
  busy,
  error,
  onSuccess,
}: {
  busy: boolean;
  error: string | null;
  onSuccess: () => void;
}) {
  const [email, setEmail] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [localBusy, setLocalBusy] = useState(false);
  const [success, setSuccess] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.error) {
        setLocalError(data?.error || 'Failed to send reset email.');
        return;
      }
      setSuccess(true);
    } catch {
      setLocalError('Network error. Please try again.');
    } finally {
      setLocalBusy(false);
    }
  }

  if (success) {
    return (
      <div className="text-center py-4 space-y-2">
        <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto">
          <Mail className="w-6 h-6 text-emerald-400" />
        </div>
        <p className="text-sm font-semibold text-foreground">Check Your Email</p>
        <p className="text-xs text-muted-foreground">
          If an account with that email exists, we&apos;ve sent a password reset link. Click the link in the email to set your new password.
        </p>
        <Button size="sm" className="mt-2" onClick={onSuccess}>
          Back to Login
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="fp-email" className="text-xs">Email</Label>
        <Input
          id="fp-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="your@email.com"
          className="text-sm"
          autoFocus
        />
        <p className="text-[11px] text-muted-foreground">
          We&apos;ll send a password reset link to your email.
        </p>
      </div>

      {(localError || error) && (
        <p className="text-xs text-destructive">{localError || error}</p>
      )}

      <Button type="submit" className="w-full" disabled={localBusy || busy}>
        {(localBusy || busy) && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
        Send Reset Link
      </Button>
    </form>
  );
}
