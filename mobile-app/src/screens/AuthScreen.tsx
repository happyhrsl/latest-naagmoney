// ============================================================================
// AuthScreen.tsx — login / register / guest (web auth-gate.tsx port)
// ============================================================================
// Layout parity with venom-arena-client components/auth/auth-gate.tsx:643-866:
//   • PURE BLACK background (bg-black) so the login logo blends seamlessly.
//   • Music toggle top-right (same va.settings.v1 music flag as Settings).
//   • Logo image + tagline "A Global Championship Snake Arena".
//   • Card "Enter the arena / Sign in or create an account to play." with 2
//     tabs (Login / Register) — guest became a SECTION below (web parity),
//     not a third tab.
//   • "or continue with" → 3-column social grid Google / Facebook / Apple
//     with brand logos (Facebook/Apple non-iOS toast the web's coming-soon
//     copy; iOS uses the native Apple button — App Store 4.8).
//   • "or" → guest section: country picker + age gate + "Play as Guest".
//   • Guest info line (Zap) + bottom links Rules · Privacy · Terms · About ·
//     Contact + © line. NO store badges (a native user already has the app).
//   • Web 4-state password strength bar: Weak / Fair / Good / Strong.
// Flows/API unchanged: login (+confirmTakeover → "Take over?"), register
// (min-6 password, optional 6-digit PIN, 13+/terms gate, referral), guest,
// Apple identityToken, forgot-password, all via the same useAuth/api calls.

import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  TextInput,
  Pressable,
  ScrollView,
  StyleSheet,
  Modal,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Image,
  Linking,
  useWindowDimensions,
  type ViewProps,
} from 'react-native';
import { Text } from '@/components/AppText';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/state/AuthProvider';
import { theme, MONO, GoldButton, GhostButton, MicroLabel, ToastHost, toast, forceThemeMode, syncThemeFromSettings } from '@/components/ui';
import { SANS } from '@/lib/fonts';

// ── Web auth-page palette (globals.css :root shadcn primitives) ────────────
// The login page is built on the shadcn primitives whose dark values are the
// warm-neutral family (web auth-gate renders inside `dark` on bg-black) —
// NOT the lobby panels' slate family. The global theme tokens now carry the
// slate values (panel retheme 20261123), so the auth page pins its own
// web-true constants here instead of following them.
const AUTH = {
  card: '#1A1A1D', // --card
  secondary: '#2A2A2E', // --secondary
  border: '#2A2A2E', // --border / --input
  muted: '#1C1C1F', // --muted (TabsList bg)
  mutedForeground: '#8F8A82', // --muted-foreground
  foreground: '#F5F5F0', // --foreground
} as const;
import { RulesModal } from '@/components/modals/RulesModal';
import { COUNTRIES, REGION_NAMES, regionOf } from '@/lib/game-config';
import { playSfx, unlockAudio, setMusicOverride, startMusic } from '@/lib/audio';
import { getSettings, updateSettings } from '@/lib/settings';
import { APP_URL } from '@/config/env';
import { consumeExchangeCode, isSessionLive, startOAuth } from '@/lib/oauth-return';
import { apiUrl } from '@/lib/api';
import {
  LogInIcon,
  UserPlusIcon,
  GhostIcon,
  MailIcon,
  KeyRoundIcon,
  EyeIcon,
  EyeOffIcon,
  ZapIcon,
  BookOpenIcon,
  GlobeIcon,
  CheckIcon,
  ShieldIcon,
  GoogleLogo,
  FacebookLogo,
  AppleLogo,
} from '@/lib/icons';

type Mode = 'login' | 'register';

// Web renders the auth forms inside a real `<form>`; RN-web TextInputs render
// <input type="password"> which Chrome flags with a DOM warning ("Password
// field is not contained in a form") when no <form> ancestor exists. A real
// <form> element on web silences it; native keeps a plain View.
function AuthForm({ children, style }: { children?: React.ReactNode; style?: ViewProps['style'] }) {
  if (Platform.OS === 'web') {
    return React.createElement('form', { autoComplete: 'on' }, <View style={style}>{children}</View>);
  }
  return <View style={style}>{children}</View>;
}

// Web ui/country-picker.tsx: label (Globe + text-[11px] font-medium + red *) →
// trigger (px-2.5 py-1.5 rounded-md text-xs; selected = border-primary/50
// bg-primary/5) → region badge (px-2 py-0.5 bg-primary/10 text-[10px] + Zap).
function CountryField({
  country,
  onPress,
  showRegion,
}: {
  country: string;
  onPress: () => void;
  showRegion?: boolean;
}) {
  const selected = COUNTRIES.find((c) => c.code === country);
  const region = selected ? regionOf(selected.code) : null;
  return (
    <View style={styles.countryField}>
      <View style={styles.pickerLabel}>
        <GlobeIcon size={12} color={theme.primary} />
        <Text style={styles.pickerLabelText}>Select your country</Text>
        <Text style={styles.pickerRequired}>*</Text>
      </View>
      <Pressable
        style={[
          styles.pickerBtn,
          selected ? styles.pickerBtnSelected : styles.pickerBtnEmpty,
        ]}
        onPress={onPress}
        accessibilityLabel="Select your country"
        accessibilityRole="button"
      >
        {selected ? (
          <>
            <Text style={styles.pickerFlag}>{selected.flag}</Text>
            <Text style={styles.pickerValue}>{selected.name}</Text>
          </>
        ) : (
          <Text style={styles.pickerPlaceholder}>Choose your country…</Text>
        )}
      </Pressable>
      {showRegion && selected && region ? (
        <View style={styles.regionBadge}>
          <ZapIcon size={12} color={theme.primary} />
          <Text style={styles.regionBadgeText}>
            Region: <Text style={styles.regionBadgeStrong}>{REGION_NAMES[region] ?? region}</Text> — You'll play on the nearest server
          </Text>
        </View>
      ) : null}
    </View>
  );
}

// Web auth-gate getPasswordStrength: score = len6/len10/upper/digit/special;
// ≤1 Weak (red, 25%) · ≤2 Fair (orange, 50%) · ≤3 Good (yellow, 75%) · else
// Strong (emerald, 100%).
function getPasswordStrength(pw: string): { label: string; color: string; width: number; score: number } {
  let score = 0;
  if (pw.length >= 6) score++;
  if (pw.length >= 10) score++;
  if (/[A-Z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  if (score <= 1) return { label: 'Weak', color: '#EF4444', width: 0.25, score };
  if (score <= 2) return { label: 'Fair', color: '#F97316', width: 0.5, score };
  if (score <= 3) return { label: 'Good', color: '#EAB308', width: 0.75, score };
  return { label: 'Strong', color: '#10B981', width: 1, score };
}

export function AuthScreen() {
  const { login, register, playAsGuest, loginWithApple, refresh } = useAuth();

  // ── OAuth return handling (web FALLBACK only) ─────────────────────────
  // The full return flow now lives at the app level:
  //   • web — App.tsx consumes the #oauth-code / #oauth-error fragment at
  //     boot (OAuthReturnGate) BEFORE the intro or this screen can mount, so
  //     a Google return lands straight in the lobby (or login + toast on
  //     failure). This effect only covers the rare case where the fragment
  //     arrives while the app is ALREADY open (hashchange).
  //   • native — the deep-link handler (naagmoney://oauth-exchange?code=…)
  //     lives in AuthProvider so Google sign-in completes from ANY screen,
  //     including the guest-upgrade banner inside the lobby.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const consume = () => {
      const m = (window.location.hash || '').match(/oauth-(code|error)=([A-Za-z0-9_-]+)/);
      if (!m) return;
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      if (m[1] === 'code') {
        consumeExchangeCode(m[2])
          .then(async (ok) => {
            if (!ok && !(await isSessionLive())) {
              // Single-use code — a racing window may have redeemed it first
              // (loser gets 400 while the session still landed). Only toast
              // when NO session exists.
              toast.error('Google sign-in could not be completed. Please try again.');
            } else {
              void refresh();
            }
          })
          .catch(() =>
            toast.error('Google sign-in could not be completed. Please try again.'),
          );
      } else {
        // Server-sent failure (web-return branch sends #oauth-error=…)
        const reason = m[2];
        toast.error(
          reason === 'csrf_mismatch'
            ? 'Google sign-in session expired. Please try again.'
            : `Google sign-in could not be completed (${reason}). Please try again.`,
        );
      }
    };
    consume();
    window.addEventListener('hashchange', consume);
    // Same-origin focus resync: a consent completed in another window of the
    // same browser profile shares this origin's cookie jar — a refresh
    // picks the session up.
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('hashchange', consume);
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  const insets = useSafeAreaInsets();
  // Web logo: max-w-[220px] sm:max-w-[260px] (sm = 640px viewport).
  const { width: windowWidth } = useWindowDimensions();
  const [mode, setMode] = useState<Mode>('login');

  // Web AuthGate parity: FORCE dark mode while the login page is mounted (the
  // login logo is drawn for a pure-black background — a light theme would be
  // unreadable). On unmount (login → HomeScreen), re-apply the user's saved
  // preference so the shell respects it.
  React.useEffect(() => {
    forceThemeMode('dark');
    return () => {
      syncThemeFromSettings();
    };
  }, []);

  // LOGIN-SCREEN MUSIC PARITY (user-reported "sound button dead after
  // sign-out"): the login screen must honor the persisted music setting at
  // ALL times, so the toggle's visible state and the audible state agree.
  // After sign-out AuthProvider keeps the override armed and the theme
  // keeps playing (button shows ON and music IS playing). But on a fresh
  // page load that skips the intro (reload / fallback OAuth return / PWA
  // re-open in the same session) NOTHING had armed the music yet — the
  // button showed "on" while the lobby was silent, so the first press only
  // flipped the setting OFF (the button looked dead). Arming the override
  // + starting the theme here is a no-op when it is already playing and
  // makes every press a real, audible toggle: press = mute, press again =
  // resume from the saved position. On web without a gesture yet this only
  // sets the wanted-flag; the first tap anywhere (global unlock listener)
  // starts it — browsers simply refuse audio earlier. Native starts now.
  React.useEffect(() => {
    if (getSettings().music) {
      unlockAudio();
      setMusicOverride(true);
      startMusic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // login
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false); // web LoginForm default
  const [showPassword, setShowPassword] = useState(false);
  const [takeover, setTakeover] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);

  // register
  const [name, setName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pin, setPin] = useState('');
  const [country, setCountry] = useState('');
  const [countryPickerOpen, setCountryPickerOpen] = useState(false);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  // Web auth-gate parity: "View Rules & Guide" bottom link opens the full guide.
  const [rulesOpen, setRulesOpen] = useState(false);
  const [referralCode, setReferralCode] = useState('');

  const [showConfirm, setShowConfirm] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Music toggle (web toggleMusic: same persisted setting as Settings modal).
  // NOTE (keep this comment true): sign-out does NOT close the override gate
  // anymore — AuthProvider.logout() only closes the session gate
  // (setMusicAllowed(false)) and stopMusicForAccountSwitch merely flushes the
  // saved position, so the theme keeps playing on this screen after
  // sign-out. Re-arming the override here is still correct: it covers the
  // fresh-page-load case (reload / OAuth return / PWA re-open) where nothing
  // has armed the music yet — WITHOUT it the button showed "on" while the
  // lobby was silent and the first press only flipped the setting OFF (the
  // button looked dead). Toggling OFF/ON pauses/resumes from the saved
  // position — the engine persists the exact {chunk, offset} pair, so a
  // toggle NEVER restarts the theme from 0.
  const [musicOn, setMusicOn] = useState(() => getSettings().music);
  const toggleMusic = () => {
    unlockAudio();
    const next = !getSettings().music;
    // ORDER MATTERS (web): arm/clear the override FIRST, then flip the
    // setting. The settings subscription fires webSyncMusic immediately —
    // with the override already armed, (allowed||override)&&music resolves
    // to START and the theme begins. Arming AFTER the flip races the sync
    // (override lands too late → musicWanted stays false → silence).
    setMusicOverride(next);
    updateSettings({ music: next });
    setMusicOn(next);
  };

  // Web getPasswordStrength parity: min is 6 (server-enforced), long-bar at 10.
  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const submit = async () => {
    // First gesture on the auth screen arms the audio context (web parity:
    // any interaction unlocks audio; otherwise lobby music never starts).
    unlockAudio();
    setError(null);
    setBusy(true);
    playSfx('click');
    try {
      if (mode === 'login') {
        if (!email.trim() || !password) {
          setError('Enter your email and password.');
          return;
        }
        const r = await login(email.trim(), password, remember);
        if (r.confirmTakeover) {
          setTakeover(true);
          return;
        }
      } else {
        if (!name.trim() || !email.trim() || !password) {
          setError('Fill in every field.');
          return;
        }
        // Server contract (route.ts): min 6 chars, confirm must match, optional
        // PIN must be exactly 6 digits when provided. Same copy as web/server.
        if (password.length < 6) {
          setError('Password must be at least 6 characters.');
          return;
        }
        if (password !== confirmPassword) {
          setError('Passwords do not match.');
          return;
        }
        // Web :1098-1101 — country is required: it decides your regional server.
        if (!country) {
          setError('Please select your country — it decides your regional server.');
          return;
        }
        if (pin && !/^\d{6}$/.test(pin)) {
          setError('Security PIN must be 6 digits.');
          return;
        }
        if (!ageConfirmed || !termsAccepted) {
          setError('Please confirm your age and accept the Terms to continue.');
          return;
        }
        await register({
          email: email.trim(),
          password,
          name: name.trim(),
          country,
          pin,
          ageConfirmed,
          termsAccepted,
          referralCode: referralCode.trim() || undefined,
        });
        toast.success('Check your inbox to verify your email (+850 chips bonus).');
      }
    } catch (e) {
      setError((e as Error).message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const playGuest = async () => {
    unlockAudio();
    setError(null);
    setBusy(true);
    playSfx('click');
    try {
      if (!country) {
        setError('Select your country to join your regional server.');
        return;
      }
      if (!ageConfirmed || !termsAccepted) {
        setError('Please confirm your age and accept the Terms to continue.');
        return;
      }
      await playAsGuest({ country, ageConfirmed, termsAccepted });
    } catch (e) {
      setError((e as Error).message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const sendReset = async () => {
    setError(null);
    setBusy(true);
    try {
      const { apiJson } = await import('@/lib/api');
      await apiJson('/api/auth/forgot-password/send', {
        method: 'POST',
        skipCsrf: true,
        body: JSON.stringify({ email: email.trim() }),
      });
      // Web :1332 — success swaps the form for the "Check Your Email" card
      // (no toast; the card IS the feedback).
      setForgotSent(true);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const closeForgot = () => {
    setForgotMode(false);
    setForgotSent(false);
    setError(null);
  };

  const openLegal = (path: string) => {
    playSfx('click');
    void Linking.openURL(`${APP_URL}${path}`).catch(() => undefined);
  };

  const gateComplete = ageConfirmed && termsAccepted;

  return (
    <View style={styles.wrap}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 20, paddingBottom: insets.bottom + 8 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Music toggle — top-right corner of the login page (web parity) */}
          <Pressable
            onPress={toggleMusic}
            style={[styles.musicToggle, { top: insets.top + 12 }]}
            accessibilityLabel={musicOn ? 'Turn music off' : 'Turn music on'}
          >
            <Text style={styles.musicEmoji}>{musicOn ? '🔊' : '🔇'}</Text>
          </Pressable>

          {/* Logo / Title — single logo image + tagline (web parity).
              U2: the web auth renders /login-logo.jpeg (1536×1024 opaque
              golden-cobra art) — NOT the transparent-sm intro art. */}
          <View style={styles.brandWrap}>
            <Image
              source={require('../../assets/login-logo.jpeg')}
              style={[styles.brandLogo, windowWidth >= 640 && styles.brandLogoWide]}
              resizeMode="contain"
              accessibilityLabel="NaagMoney logo"
            />
            <Text style={styles.brandTagline}>A Global Championship Snake Arena</Text>
          </View>

          {forgotMode ? (
            /* ── Forgot password (web opens a Dialog; inline swap, same flow) ──
               Web :1340-1355 — success swaps the form for the "Check Your Email"
               card (emerald mail tile + copy + Back to Login). */
            <View style={styles.card}>
              <View style={styles.cardHead}>
                <View style={styles.titleRow}>
                  <KeyRoundIcon size={16} color={theme.primary} />
                  <Text style={styles.cardTitle}>Reset Password</Text>
                </View>
                <Text style={styles.cardSubtitle}>Enter your email and we'll send you a password reset link.</Text>
              </View>
              {forgotSent ? (
                <View style={styles.forgotSentBox}>
                  <View style={styles.forgotMailTile}>
                    <MailIcon size={24} color={theme.emerald400} />
                  </View>
                  <Text style={styles.forgotSentTitle}>Check Your Email</Text>
                  <Text style={styles.forgotSentCopy}>
                    If an account with that email exists, we've sent a password reset link. Click the
                    link in the email to set your new password.
                  </Text>
                  <AuthSubmitButton label="Back to Login" onPress={closeForgot} style={{ marginTop: 8 }} />
                </View>
              ) : (
                <>
                  <AuthField label="Email">
                    <View style={styles.inputRow}>
                      <MailIcon size={12} color={AUTH.mutedForeground} />
                      <TextInput
                        style={styles.input}
                        placeholder="your@email.com"
                        placeholderTextColor={AUTH.mutedForeground}
                        autoCapitalize="none"
                        keyboardType="email-address"
                        value={email}
                        onChangeText={setEmail}
                      />
                    </View>
                    {/* Web :1371-1373 */}
                    <Text style={styles.fieldHint}>We'll send a password reset link to your email.</Text>
                  </AuthField>
                  {error ? <Text style={styles.error}>{error}</Text> : null}
                  <AuthSubmitButton label="Send Reset Link" onPress={sendReset} disabled={busy} />
                  <Pressable onPress={closeForgot} hitSlop={8}>
                    <Text style={styles.link}>← Back to login</Text>
                  </Pressable>
                </>
              )}
            </View>
          ) : (
            <>
              {/* ── Card: Enter the arena ── */}
              <View style={styles.card}>
                <View style={styles.cardHead}>
                  <Text style={styles.cardTitle}>Enter the arena</Text>
                  <Text style={styles.cardSubtitle}>Sign in or create an account to play.</Text>
                </View>

                {/* 2 tabs — Login / Register (web Tabs grid-cols-2 h-7) */}
                <View style={styles.tabStrip}>
                  {(['login', 'register'] as Mode[]).map((m) => {
                    const active = mode === m;
                    return (
                      <Pressable
                        key={m}
                        style={[styles.tab, active && styles.tabActive]}
                        onPress={() => {
                          setMode(m);
                          setError(null);
                          playSfx('click');
                        }}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={m === 'login' ? 'Login' : 'Register'}
                      >
                        {m === 'login' ? (
                          <LogInIcon size={12} color={active ? AUTH.foreground : AUTH.mutedForeground} />
                        ) : (
                          <UserPlusIcon size={12} color={active ? AUTH.foreground : AUTH.mutedForeground} />
                        )}
                        <Text style={[styles.tabText, active && styles.tabTextActive]}>
                          {m === 'login' ? 'Login' : 'Register'}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {mode === 'login' ? (
                  <AuthForm style={styles.form}>
                    <AuthField label="Email">
                      <View style={styles.inputRow}>
                        <MailIcon size={12} color={AUTH.mutedForeground} />
                        <TextInput
                          style={styles.input}
                          placeholder="your@email.com"
                          placeholderTextColor={AUTH.mutedForeground}
                          autoCapitalize="none"
                          keyboardType="email-address"
                          value={email}
                          onChangeText={setEmail}
                        />
                      </View>
                    </AuthField>
                    <AuthField label="Password">
                      <View style={styles.inputRow}>
                        <KeyRoundIcon size={12} color={AUTH.mutedForeground} />
                        <TextInput
                          style={styles.input}
                          placeholder="••••••••"
                          placeholderTextColor={AUTH.mutedForeground}
                          secureTextEntry={!showPassword}
                          value={password}
                          onChangeText={setPassword}
                        />
                        <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={8} accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
                          {showPassword ? (
                            <EyeOffIcon size={12} color={AUTH.mutedForeground} />
                          ) : (
                            <EyeIcon size={12} color={AUTH.mutedForeground} />
                          )}
                        </Pressable>
                      </View>
                    </AuthField>

                    {/* Remember me */}
                    <Pressable style={styles.checkRow} onPress={() => setRemember((v) => !v)} accessibilityLabel="Remember me for 30 days">
                      <View style={[styles.checkBox, remember && styles.checkBoxOn]}>
                        {remember ? <Text style={styles.checkMark}>✓</Text> : null}
                      </View>
                      <Text style={styles.checkLabel}>Remember me (30 days)</Text>
                    </Pressable>

                    {error ? (
                      <View style={styles.errorRow}>
                        <ShieldIcon size={12} color={theme.danger} />
                        <Text style={styles.error}>{error}</Text>
                      </View>
                    ) : null}

                    <AuthSubmitButton label="Login" onPress={submit} disabled={busy} />

                    {/* Cross-links */}
                    <View style={styles.crossLinks}>
                      <Pressable onPress={() => setMode('register')} hitSlop={6}>
                        <Text style={styles.link}>
                          Don't have an account? <Text style={styles.linkStrong}>Register</Text>
                        </Text>
                      </Pressable>
                      <Pressable onPress={() => setForgotMode(true)} hitSlop={6}>
                        <Text style={styles.link}>Forgot Password?</Text>
                      </Pressable>
                    </View>
                  </AuthForm>
                ) : (
                  <AuthForm style={styles.formRegister}>
                    <AuthField label="Display name (up to 20 chars)">
                      <TextInput
                        style={styles.input}
                        placeholder="ViperStrike"
                        placeholderTextColor={AUTH.mutedForeground}
                        value={name}
                        onChangeText={setName}
                        maxLength={20}
                      />
                    </AuthField>
                    <AuthField label="Email">
                      <View style={styles.inputRow}>
                        <MailIcon size={12} color={AUTH.mutedForeground} />
                        <TextInput
                          style={styles.input}
                          placeholder="your@email.com"
                          placeholderTextColor={AUTH.mutedForeground}
                          autoCapitalize="none"
                          keyboardType="email-address"
                          value={email}
                          onChangeText={setEmail}
                        />
                      </View>
                    </AuthField>
                    <AuthField label="Password (min 6 chars)">
                      <View style={styles.inputRow}>
                        <KeyRoundIcon size={12} color={AUTH.mutedForeground} />
                        <TextInput
                          style={styles.input}
                          placeholder="••••••••"
                          placeholderTextColor={AUTH.mutedForeground}
                          secureTextEntry={!showPassword}
                          value={password}
                          onChangeText={(v) => setPassword(v)}
                        />
                        <Pressable onPress={() => setShowPassword((v) => !v)} hitSlop={8} accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}>
                          {showPassword ? (
                            <EyeOffIcon size={12} color={AUTH.mutedForeground} />
                          ) : (
                            <EyeIcon size={12} color={AUTH.mutedForeground} />
                          )}
                        </Pressable>
                      </View>
                      {/* Web 4-state strength indicator (Weak/Fair/Good/Strong) */}
                      {password.length > 0 && (
                        <View style={styles.strengthWrap}>
                          <View style={styles.strengthTrack}>
                            <View
                              style={[
                                styles.strengthFill,
                                { width: `${Math.round(strength.width * 100)}%`, backgroundColor: strength.color },
                              ]}
                            />
                          </View>
                          <Text style={styles.strengthLabel}>
                            Strength:{' '}
                            <Text style={{ color: strength.score >= 3 ? '#10B981' : strength.score >= 2 ? '#EAB308' : '#EF4444' }}>
                              {strength.label}
                            </Text>
                          </Text>
                        </View>
                      )}
                    </AuthField>
                    <AuthField label="Confirm Password">
                      <View style={styles.inputRow}>
                        <KeyRoundIcon size={12} color={AUTH.mutedForeground} />
                        <TextInput
                          style={styles.input}
                          placeholder="••••••••"
                          placeholderTextColor={AUTH.mutedForeground}
                          secureTextEntry={!showConfirm}
                          value={confirmPassword}
                          onChangeText={setConfirmPassword}
                        />
                        {/* Web :1208-1215 — confirm field gets its own eye toggle */}
                        <Pressable
                          onPress={() => setShowConfirm((v) => !v)}
                          hitSlop={8}
                          accessibilityLabel={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                        >
                          {showConfirm ? (
                            <EyeOffIcon size={12} color={AUTH.mutedForeground} />
                          ) : (
                            <EyeIcon size={12} color={AUTH.mutedForeground} />
                          )}
                        </Pressable>
                      </View>
                    </AuthField>
                    <AuthField label="Security PIN (6 digits, optional)">
                      <TextInput
                        style={styles.input}
                        placeholder="e.g. 123456"
                        placeholderTextColor={AUTH.mutedForeground}
                        keyboardType="number-pad"
                        maxLength={6}
                        value={pin}
                        onChangeText={(v) => setPin(v.replace(/\D/g, ''))}
                      />
                    </AuthField>
                    <CountryField country={country} onPress={() => setCountryPickerOpen(true)} showRegion />
                    <AuthField label="Referral Code (optional)">
                      <TextInput
                        style={[styles.input, { fontFamily: MONO }]}
                        placeholder="e.g. VIPER-A7X2"
                        placeholderTextColor={AUTH.mutedForeground}
                        autoCapitalize="characters"
                        maxLength={12}
                        value={referralCode}
                        onChangeText={(v) => setReferralCode(v.toUpperCase().trim())}
                      />
                      <Text style={styles.fieldHint}>Enter a friend's code — you both earn 2,500 chips after you play 5 matches!</Text>
                    </AuthField>
                    <AgeGate
                      ageConfirmed={ageConfirmed}
                      setAgeConfirmed={setAgeConfirmed}
                      termsAccepted={termsAccepted}
                      setTermsAccepted={setTermsAccepted}
                    />
                    {error ? (
                      <View style={styles.errorRow}>
                        <ShieldIcon size={12} color={theme.danger} />
                        <Text style={styles.error}>{error}</Text>
                      </View>
                    ) : null}
                    <AuthSubmitButton
                      label="Create Account"
                      onPress={submit}
                      disabled={busy || !gateComplete}
                    />
                    {!gateComplete ? <Text style={styles.fieldHintCenter}>You must confirm both to continue</Text> : null}
                    <View style={{ alignItems: 'center' }}>
                      <Pressable onPress={() => setMode('login')} hitSlop={6}>
                        <Text style={styles.link}>
                          Already have an account? <Text style={styles.linkStrong}>Login</Text>
                        </Text>
                      </Pressable>
                    </View>
                  </AuthForm>
                )}

              {/* ── Divider: or continue with (web: line + centered bg-card label) ── */}
              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>or continue with</Text>
                <View style={styles.dividerLine} />
              </View>

              {/* ── Social login: 3-col brand grid (web parity) ── */}
              <View style={styles.socialGrid}>
                <Pressable
                  style={({ pressed }) => [styles.socialBtn, pressed && styles.pressed]}
                  disabled={busy}
                  onPress={() => {
                    unlockAudio();
                    // Google OAuth (docs/SERVER-PATCH-OAUTH.md — one-time
                    // exchange-code patch). STAY-IN-APP (the fix for
                    // "Google login directs me to the website / opens a new
                    // tab"): startOAuth opens the consent inside THIS app —
                    // on web a small POPUP window (postMessage relay back,
                    // popup-blocked fallback = same-tab), on native an
                    // IN-APP auth session (iOS ASWebAuthenticationSession /
                    // Android Custom Tab) returning via the naagmoney://
                    // deep link — no second app copy, no stray browser tab.
                    // The consent entry MUST stay on the apex — the
                    // oauth_state/oauth_client cookies are host-only and
                    // Google's registered redirect_uri is the APEX callback.
                    // The server hands back a one-time exchange code (web:
                    // #oauth-code fragment in the popup / native:
                    // naagmoney:// deep link) which the APP redeems into its
                    // own cookie jar — the session never lands on the
                    // website, and the user comes straight back into the
                    // app (boot gate → lobby; no intro or login replay).
                    startOAuth('google');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Continue with Google"
                >
                  <GoogleLogo size={12} />
                  <Text style={styles.socialText}>Google</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.socialBtn, pressed && styles.pressed]}
                  disabled={busy}
                  onPress={async () => {
                    unlockAudio();
                    // Facebook OAuth — SAME stay-in-app flow as Google
                    // (startOAuth: web = consent popup, native = in-app auth
                    // session; NEVER a separate browser tab). The server's
                    // generic OAuth plumbing (oauth.ts OAUTH_PROVIDERS) already
                    // supports facebook; it only 302s once the operator sets
                    // FACEBOOK_CLIENT_ID/SECRET on the host. Precheck: when
                    // unconfigured the route answers 200 JSON
                    // {notConfigured:true} — keep the honest toast instead of
                    // showing raw JSON inside the consent sheet. The moment
                    // credentials exist, this button behaves exactly like
                    // Google with zero further code changes.
                    try {
                      const res = await fetch(apiUrl('/api/auth/social-login?provider=facebook'), {
                        redirect: 'manual',
                      });
                      const redirected =
                        res.type === 'opaqueredirect' || res.status === 302 || res.status === 307;
                      if (!redirected) {
                        const text = await res.text();
                        let notConfigured = false;
                        try {
                          notConfigured = !!JSON.parse(text)?.notConfigured;
                        } catch {
                          /* non-JSON body — treat as configured */
                        }
                        if (notConfigured) {
                          toast.info('Facebook Sign In is coming soon. Please use Google or email/password for now.');
                          return;
                        }
                      }
                    } catch {
                      /* precheck failed (offline / CORS) — let the real flow run */
                    }
                    setError(null);
                    startOAuth('facebook');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Continue with Facebook"
                >
                  <FacebookLogo size={12} />
                  <Text style={styles.socialText}>Facebook</Text>
                </Pressable>
                {Platform.OS === 'ios' ? (
                  // P1-SIWA: native Sign in with Apple (ASAuthorizationAppleIDRequest
                  // → identityToken → /api/auth/apple) — App Store 4.8 requirement.
                  <AppleAuthentication.AppleAuthenticationButton
                    buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                    buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE_OUTLINE}
                    cornerRadius={8}
                    style={styles.appleBtn}
                    onPress={async () => {
                      unlockAudio();
                      setError(null);
                      setBusy(true);
                      try {
                        const credential = await AppleAuthentication.signInAsync({
                          requestedScopes: [
                            AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
                            AppleAuthentication.AppleAuthenticationScope.EMAIL,
                          ],
                        });
                        if (!credential.identityToken) {
                          setError('Sign in with Apple returned no token.');
                          return;
                        }
                        await loginWithApple(
                          credential.identityToken,
                          credential.user,
                          credential.fullName
                            ? { givenName: credential.fullName.givenName ?? undefined, familyName: credential.fullName.familyName ?? undefined }
                            : undefined,
                        );
                      } catch (e) {
                        const code = (e as { code?: string }).code;
                        if (code !== 'ERR_CANCELED') {
                          setError((e as Error).message || 'Apple sign-in failed');
                        }
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                ) : (
                  <Pressable
                    style={({ pressed }) => [styles.socialBtn, pressed && styles.pressed]}
                    disabled={busy}
                    onPress={() => {
                      playSfx('click');
                      toast.info('Sign in with Apple is coming soon. Please use Google or email/password for now.');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Sign in with Apple"
                  >
                    <AppleLogo size={12} />
                    <Text style={styles.socialText}>Apple</Text>
                  </Pressable>
                )}
              </View>

              {/* ── Divider: or ── */}
              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>or</Text>
                <View style={styles.dividerLine} />
              </View>

              {/* ── Guest play section (web GuestPlaySection) ── */}
              <View style={styles.guestSection}>
                <CountryField country={country} onPress={() => setCountryPickerOpen(true)} showRegion />
                <AgeGate
                  ageConfirmed={ageConfirmed}
                  setAgeConfirmed={setAgeConfirmed}
                  termsAccepted={termsAccepted}
                  setTermsAccepted={setTermsAccepted}
                />
                <AuthSecondaryButton
                  label="Play as Guest"
                  icon={<GhostIcon size={12} color={AUTH.foreground} />}
                  onPress={() => void playGuest()}
                  disabled={busy || !country || !gateComplete}
                />
                {!country ? (
                  <Text style={styles.fieldHintCenter}>Select your country to join your regional server</Text>
                ) : !gateComplete ? (
                  <Text style={styles.fieldHintCenter}>You must confirm both to continue</Text>
                ) : null}
              </View>

              {/* ── Bottom info + links ── */}
              <View style={styles.footerInfo}>
                <View style={styles.guestInfo}>
                  <ZapIcon size={12} color={theme.goldBright} />
                  <Text style={styles.guestInfoText}>
                    Guests get 150 starter chips. A guest account lives only on this device — register
                    (or upgrade later in Profile) to make your career permanent.
                  </Text>
                </View>

                {/* Bottom links: Rules & Guide · Privacy · Terms · About · Contact */}
                <View style={styles.bottomLinks}>
                  <Pressable
                    onPress={() => {
                      unlockAudio();
                      setRulesOpen(true);
                    }}
                    hitSlop={6}
                    style={({ pressed }) => [styles.bottomLinkBtn, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel="View rules and guide"
                  >
                    <BookOpenIcon size={12} color={theme.primary} />
                    <Text style={styles.bottomLinkGold}>View Rules & Guide</Text>
                  </Pressable>
                  <Text style={styles.dot}>·</Text>
                  <Pressable onPress={() => openLegal('/privacy')} hitSlop={6}>
                    <Text style={styles.bottomLink}>Privacy Policy</Text>
                  </Pressable>
                  <Text style={styles.dot}>·</Text>
                  <Pressable onPress={() => openLegal('/terms')} hitSlop={6}>
                    <Text style={styles.bottomLink}>Terms</Text>
                  </Pressable>
                  <Text style={styles.dot}>·</Text>
                  <Pressable onPress={() => openLegal('/about')} hitSlop={6}>
                    <Text style={styles.bottomLink}>About</Text>
                  </Pressable>
                  <Text style={styles.dot}>·</Text>
                  <Pressable onPress={() => openLegal('/contact')} hitSlop={6}>
                    <Text style={styles.bottomLink}>Contact</Text>
                  </Pressable>
                </View>
                <Text style={styles.copyright}>© {new Date().getFullYear()} NaagMoney. All Rights Reserved.</Text>
              </View>

              {notice ? <Text style={styles.notice}>{notice}</Text> : null}
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Country picker modal */}
      <Modal visible={countryPickerOpen} animationType="slide">
        <View style={[styles.pickerModal, { paddingTop: insets.top + 12 }]}>
          <MicroLabel>SELECT COUNTRY</MicroLabel>
          <FlatList
            data={COUNTRIES}
            keyExtractor={(c) => c.code}
            renderItem={({ item }) => (
              <Pressable
                style={styles.countryRow}
                onPress={() => {
                  setCountry(item.code);
                  setCountryPickerOpen(false);
                  playSfx('click');
                }}
              >
                <Text style={styles.countryFlag}>{item.flag}</Text>
                <Text style={styles.countryName}>{item.name}</Text>
              </Pressable>
            )}
            keyboardShouldPersistTaps="handled"
          />
          <GhostButton label="CANCEL" onPress={() => setCountryPickerOpen(false)} />
        </View>
      </Modal>

      {/* Takeover confirm dialog (web "take over?" Dialog) */}
      <Modal visible={takeover} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Account already logged in</Text>
            <Text style={styles.modalBody}>
              This account is already logged in on another device. Taking over will log out the other
              device.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {/* Web :909-929 — [Take over (primary), Cancel (secondary)] order */}
              <GoldButton
                label="Take over"
                onPress={async () => {
                  setTakeover(false);
                  setBusy(true);
                  try {
                    const { apiFetch } = await import('@/lib/api');
                    const res = await apiFetch('/api/auth/login', {
                      method: 'POST',
                      skipCsrf: true,
                      body: JSON.stringify({ email, password, remember: false, forceTakeover: true }),
                    });
                    if (!res.ok) {
                      const data = await res.json().catch(() => ({}));
                      setError((data as { error?: string }).error || 'Login failed');
                    } else {
                      await login(email, password, remember);
                    }
                  } catch (e) {
                    // SECOND-AUDIT FIX #19: this second login call had no catch —
                    // a network failure left an unhandled rejection, the spinner
                    // stuck, and the takeover dialog silently reopened. Show the
                    // error and return to the normal form instead.
                    setError(e instanceof Error ? e.message : 'Login failed — try again');
                    setTakeover(false);
                  } finally {
                    setBusy(false);
                  }
                }}
                style={{ flex: 1 }}
              />
              <GhostButton label="Cancel" onPress={() => setTakeover(false)} style={{ flex: 1 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Official Guide & Rules (bottom link parity) */}
      <RulesModal visible={rulesOpen} onClose={() => setRulesOpen(false)} />

      {/* Toasts (sonner parity — social coming-soon stubs, reset notices) */}
      <ToastHost topInset={insets.top + 8} />
    </View>
  );
}

// ── U3: AuthScreen-local COMPACT control set (web auth-gate.tsx metrics) ────
// The web auth page renders shadcn/ui primitives at smaller sizes than the
// lobby (TabsList h-7, Input h-6, Button sm h-8, outline h-7). Those sizes
// must NOT leak into the shared GoldButton/GhostButton used by other
// screens, so the auth forms get their own components here.

/** Web `<Label className="text-xs">` + form field (space-y-1 = 4px gap). */
function AuthField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={{ gap: 4 }}>{children}</View>
    </View>
  );
}

/** Web `<Button type="submit" size="sm">` — h-8 rounded-md gap-1.5 text-xs font-medium. */
function AuthSubmitButton({
  label,
  icon,
  onPress,
  disabled,
  style,
}: {
  label: string;
  icon?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  style?: ViewProps['style'];
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.submitBtn,
        { backgroundColor: theme.primary },
        disabled && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.submitBtnRow}>
        {icon}
        <Text style={[styles.submitBtnText, { color: theme.primaryForeground }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

/** Web `<Button variant="secondary" size="sm">` — h-8 bg-secondary gap-1.5. */
function AuthSecondaryButton({
  label,
  icon,
  onPress,
  disabled,
  style,
}: {
  label: string;
  icon?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  style?: ViewProps['style'];
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.submitBtn,
        { backgroundColor: AUTH.secondary },
        disabled && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.submitBtnRow}>
        {icon}
        <Text style={[styles.submitBtnText, { color: AUTH.foreground }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

function AgeGate({
  ageConfirmed,
  setAgeConfirmed,
  termsAccepted,
  setTermsAccepted,
}: {
  ageConfirmed: boolean;
  setAgeConfirmed: (v: boolean) => void;
  termsAccepted: boolean;
  setTermsAccepted: (v: boolean) => void;
}) {
  return (
    // Web auth/age-gate.tsx: rounded-md border-border/60 bg-muted/20 p-2
    // space-y-1.5; 14px checkbox (mt-0.5) + text-xs leading-snug label; the
    // check mark is text-foreground h-2.5 (box keeps its dark fill).
    <View style={styles.gateBox}>
      <Pressable
        style={styles.gateRow}
        onPress={() => setAgeConfirmed(!ageConfirmed)}
        accessibilityLabel="I am 13 years of age or older"
      >
        {/* Web age-gate.tsx:56-63 — the box keeps bg-background/border-input
            whether checked or not (NO fill change); only the glyph appears. */}
        <View style={[styles.gateCheckWrap, styles.checkBox]}>
          {ageConfirmed ? <CheckIcon size={10} color={theme.foreground} /> : null}
        </View>
        <Text style={styles.gateLabel}>I am 13 years of age or older.</Text>
      </Pressable>
      <View style={styles.gateRow}>
        {/* Web terms checkbox is a bare control (span text does NOT toggle) */}
        <Pressable
          onPress={() => setTermsAccepted(!termsAccepted)}
          accessibilityLabel="I accept the Terms of Service and Privacy Policy"
          hitSlop={6}
        >
          <View style={[styles.gateCheckWrap, styles.checkBox]}>
            {termsAccepted ? <CheckIcon size={10} color={theme.foreground} /> : null}
          </View>
        </Pressable>
        <Text style={styles.gateLabel}>
          I agree to the{' '}
          <Text
            style={styles.gateLink}
            onPress={() => void Linking.openURL(`${APP_URL}/terms`).catch(() => undefined)}
          >
            Terms of Service
          </Text>
          {' '}and{' '}
          <Text
            style={styles.gateLink}
            onPress={() => void Linking.openURL(`${APP_URL}/privacy`).catch(() => undefined)}
          >
            Privacy Policy
          </Text>
          .
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // PURE BLACK (web bg-black) — blends with the login logo's black background.
  wrap: { flex: 1, backgroundColor: '#000000' },
  scroll: { flex: 1 },
  // Web column: w-full max-w-sm space-y-0.5 — the logo block and the card are
  // separated by exactly this 2px gap (no extra margins).
  content: { paddingHorizontal: 12, gap: 2, maxWidth: 384, width: '100%', alignSelf: 'center' },
  musicToggle: {
    position: 'absolute',
    right: 12,
    width: 36,
    height: 36,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
  musicEmoji: { fontSize: 14 },
  brandWrap: { alignItems: 'center', gap: 0 },
  // Web: max-w-[220px] sm:max-w-[260px] rounded-lg; login-logo.jpeg is
  // 1536×1024 (1.5 aspect) — U2: the REAL opaque login art. Explicit heights
  // because RN-web Image drops the `aspectRatio` style (renders the natural
  // 1024px height and pushes the card below the fold).
  brandLogo: { width: 220, height: 147, maxWidth: '100%', borderRadius: 8 },
  brandLogoWide: { width: 260, height: 173 },
  brandTagline: {
    color: 'rgba(143,138,130,0.7)',
    fontSize: 11,
    fontFamily: MONO,
    marginTop: -2,
  },
  // Web Card: py-1 gap-0.5 rounded-xl border-primary/20 bg-card/80 — ONE card
  // wraps header + tabs + form + social + guest + footer (web CardContent).
  card: {
    backgroundColor: 'rgba(26,26,29,0.8)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.2)',
    paddingVertical: 4,
    paddingHorizontal: 12,
    gap: 2,
  },
  // Web CardHeader px-3 pb-0 gap-1 — flush at the card's 4px top padding.
  cardHead: { gap: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  cardTitle: { color: AUTH.foreground, fontSize: 12, fontWeight: '600' },
  cardSubtitle: { color: AUTH.mutedForeground, fontSize: 11 },
  // Web TabsList: grid w-full grid-cols-2 h-7 rounded-lg p-[3px] (no gap).
  tabStrip: {
    flexDirection: 'row',
    backgroundColor: AUTH.muted,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AUTH.border,
    padding: 3,
    height: 28,
  },
  // TabsTrigger: rounded-md border border-transparent px-2 py-1 gap-1.5
  // font-medium; active = dark:bg-input/30 + dark:border-input + dark:text-foreground.
  tab: { flex: 1, borderRadius: 6, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
  tabActive: { backgroundColor: 'rgba(42,42,46,0.3)', borderWidth: 1, borderColor: AUTH.border },
  tabText: { color: AUTH.mutedForeground, fontWeight: '500', fontSize: 12 },
  // Active trigger text = --foreground in dark (web dark:data-[state=active]:text-foreground).
  tabTextActive: { color: AUTH.foreground, fontWeight: '500' },
  // Login form = web space-y-1.5; tabsList→form = card gap 2 + tabs gap-0.5 2
  // + TabsContent mt-1 4 → paddingTop 4. Register form = space-y-0.5 + mt-0.
  form: { gap: 6, paddingTop: 4 },
  formRegister: { gap: 2, paddingTop: 0 },
  fieldLabel: { color: AUTH.foreground, fontSize: 12, fontWeight: '500' },
  // Web Input: h-6 rounded-md border-input dark:bg-input/30 text-xs.
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(42,42,46,0.3)',
    borderRadius: 6,
    borderWidth: 1,
    borderColor: AUTH.border,
    paddingHorizontal: 8,
    height: 24,
  },
  input: {
    flex: 1,
    color: AUTH.foreground,
    fontSize: 12,
    paddingVertical: 0,
    fontFamily: SANS,
  },
  fieldHint: { color: AUTH.mutedForeground, fontSize: 11 },
  // Web :118/:1275 — 10px gate hints are text-slate-500 (#64748B), not
  // muted-foreground (#8F8A82).
  fieldHintCenter: { color: theme.slate500, fontSize: 10, textAlign: 'center' },
  // Web remember-me: ≈14px checkbox + text-[11px] label, gap-1.5, no min-height.
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 18 },
  checkBox: {
    width: 14,
    height: 14,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: AUTH.border,
    backgroundColor: theme.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBoxOn: { backgroundColor: theme.primary, borderColor: theme.primary },
  checkMark: { color: theme.primaryForeground, fontSize: 10, fontWeight: '900' },
  checkLabel: { color: AUTH.mutedForeground, fontSize: 11, flex: 1 },
  strengthWrap: { gap: 2 },
  strengthTrack: {
    height: 6,
    backgroundColor: AUTH.card,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AUTH.border,
  },
  strengthFill: { height: '100%', borderRadius: 999 },
  strengthLabel: { color: AUTH.mutedForeground, fontSize: 11 },
  error: { color: theme.danger, fontSize: 12 },
  // Web :994/:1263 — Shield glyph 12px inline before the error copy (gap-1).
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // Web :1340-1354 — "Check Your Email" success block.
  forgotSentBox: { alignItems: 'center', gap: 8, paddingVertical: 16 },
  // w-12 h-12 rounded-full bg-emerald-500/10 border-emerald-500/20.
  forgotMailTile: {
    width: 48,
    height: 48,
    borderRadius: 999,
    backgroundColor: 'rgba(16,185,129,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  forgotSentTitle: { color: AUTH.foreground, fontSize: 14, fontWeight: '600' },
  forgotSentCopy: { color: AUTH.mutedForeground, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  link: { color: theme.primary, fontSize: 11 },
  linkStrong: { fontWeight: '700' },
  crossLinks: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  // Web divider: relative my-1 with bg-card px-2 label.
  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: 4 },
  dividerLine: { flex: 1, height: 1, backgroundColor: AUTH.border },
  dividerText: {
    color: AUTH.mutedForeground,
    fontSize: 11,
    backgroundColor: 'rgba(26,26,29,0.8)',
    paddingHorizontal: 8,
    overflow: 'hidden',
  },
  // Web social buttons: `<Button variant="outline" className="w-full text-[11px] h-7">`
  // — h-7 rounded-md border bg-input/30, gap-1.5 between icon and label.
  socialGrid: { flexDirection: 'row', gap: 6 },
  socialBtn: {
    flex: 1,
    height: 28,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: AUTH.border,
    backgroundColor: theme.background, // web Button outline = bg-background (#0C0C0E dark)
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  appleBtn: { flex: 1, height: 28 },
  socialText: { color: AUTH.foreground, fontSize: 11 },
  // Web GuestPlaySection space-y-1.5.
  guestSection: { gap: 6 },
  // Web footer: mt-0 space-y-0 — links and copyright follow with 0 gap.
  footerInfo: { gap: 0 },
  guestInfo: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  guestInfoText: { color: AUTH.mutedForeground, fontSize: 11, flex: 1, lineHeight: 16 },
  bottomLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  bottomLinkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 16 },
  bottomLinkGold: { color: theme.primary, fontSize: 11 },
  bottomLink: { color: AUTH.mutedForeground, fontSize: 11 },
  dot: { color: AUTH.border, fontSize: 11 },
  copyright: { color: 'rgba(143,138,130,0.6)', fontSize: 10, textAlign: 'center', paddingTop: 4 },
  notice: { color: theme.success, fontSize: 12, textAlign: 'center' },
  // Web ui/country-picker.tsx — label text-[11px] font-medium gap-1; trigger
  // px-2.5 py-1.5 rounded-md text-xs (selected = border-primary/50
  // bg-primary/5, empty = border-border bg-background); region badge px-2
  // py-0.5 rounded bg-primary/10 text-[10px] text-primary + Zap w-3.
  countryField: { gap: 4 },
  pickerLabel: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pickerLabelText: { color: AUTH.foreground, fontSize: 11, fontWeight: '500' },
  pickerRequired: { color: '#EF4444', fontSize: 11 },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 28,
  },
  pickerBtnSelected: { borderColor: 'rgba(212,175,55,0.5)', backgroundColor: 'rgba(212,175,55,0.05)' },
  pickerBtnEmpty: { borderColor: AUTH.border, backgroundColor: theme.background },
  pickerFlag: { fontSize: 16 },
  regionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(212,175,55,0.1)',
  },
  regionBadgeText: { color: theme.primary, fontSize: 10, flex: 1 },
  regionBadgeStrong: { fontWeight: '700' },
  // Web age-gate box: rounded-md border-border/60 bg-muted/20 p-2 space-y-1.5.
  gateBox: {
    borderWidth: 1,
    borderColor: 'rgba(42,42,46,0.6)',
    borderRadius: 6,
    backgroundColor: 'rgba(28,28,31,0.2)',
    padding: 8,
    gap: 6,
  },
  gateRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  gateCheckWrap: { marginTop: 2 },
  gateLabel: { color: 'rgba(245,245,240,0.9)', fontSize: 12, lineHeight: 16, flex: 1 },
  gateLink: { color: theme.primary, fontSize: 12, lineHeight: 16 },
  // U3 compact submit — web Button size="sm": h-8 rounded-md px-3 gap-1.5
  // text-xs font-medium.
  submitBtn: {
    height: 32,
    borderRadius: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  submitBtnText: { fontSize: 12, fontWeight: '500', letterSpacing: 0.2 },
  disabled: { opacity: 0.45 },
  pickerValue: { color: AUTH.foreground, fontSize: 12 },
  pickerPlaceholder: { color: AUTH.mutedForeground, fontSize: 12 },
  pickerModal: { flex: 1, backgroundColor: theme.background, padding: 20, gap: 12 },
  countryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    minHeight: 44,
    borderBottomWidth: 1,
    borderBottomColor: AUTH.border,
  },
  countryFlag: { fontSize: 22 },
  countryName: { color: AUTH.foreground, fontSize: 15 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: AUTH.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: AUTH.border,
    padding: 20,
    gap: 12,
    width: '100%',
  },
  modalTitle: { color: AUTH.foreground, fontWeight: '800', fontSize: 16 },
  modalBody: { color: AUTH.mutedForeground, fontSize: 13, lineHeight: 19 },
  // Google handoff modal extras
  googleBadge: {
    alignSelf: 'center',
    width: 40,
    height: 40,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: AUTH.border,
    backgroundColor: AUTH.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalHint: { color: AUTH.mutedForeground, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  googleContinueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: '#FACC15',
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignSelf: 'stretch',
  },
  googleContinueText: {
    color: '#0F172A',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
});

export default AuthScreen;
