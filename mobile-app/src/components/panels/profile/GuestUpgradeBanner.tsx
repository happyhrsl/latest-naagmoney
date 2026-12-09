// ============================================================================
// GuestUpgradeBanner.tsx — native port of web player-profile/guest-upgrade.tsx
// (GuestUpgradeBanner). Guests only. Referral-reward popup variant + standard
// banner + inline upgrade form:
//   GET  /api/player/referral → { hasReferrer } gates the reward popup
//   POST /api/auth/upgrade    { name, email, password, pin, referralCode? }
// The server rotates the CSRF token on upgrade (response carries csrfToken),
// which we re-cache so later mutations keep passing the CSRF check.
//
// WEB-EXACT closed-state banner (guest-upgrade.tsx :73-97, mobile 390px):
// p-4 rounded-2xl gradient banner; flex-col gap-3; row = 40×40 r14
// bg-amber-500/15 border-amber-500/30 icon box (Shield w-5) + title
// text-sm bold amber-300 / body text-xs slate-400 mt-0.5; CTA = px-4 py-2
// r14 amber-500→amber-600 gradient, border-amber-500, text-xs bold WHITE,
// UserPlus w-3.5 icon + "Upgrade Now" (NOT uppercase). Light mode: the
// from-amber-950 gradient becomes the ivory #FFF→#FFFDF5→#FEF3C7 card with
// border #F5A33E (globals.css :299-305), icon box #FEF3C7/#FCD34D, and the
// CTA keeps its amber gradient with DARK text (text-white→#0F172A remap).
// ============================================================================

import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { ApiError, apiJson, setCsrfToken } from '@/lib/api';
import { startOAuth, type OAuthProviderId } from '@/lib/oauth-return';
import {
  theme,
  Panel,
  MicroLabel,
  GhostButton,
  useStyles,
  getThemeMode,
} from '@/components/ui';
import type { PlayerProfile } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { ShieldIcon, UserPlusIcon } from '@/lib/icons';

interface ReferralInfo {
  hasReferrer?: boolean;
  referrerMatchesPlayed?: number;
}

interface UpgradeResponse {
  player?: PlayerProfile;
  csrfToken?: string;
  error?: string;
}

const SOCIAL_PROVIDERS = ['google', 'facebook', 'apple'] as const;

export function GuestUpgradeBanner({ refresh }: { refresh: () => Promise<void> }) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [referralCode, setReferralCode] = useState('');

  // Check if this guest has a pending referral (was referred by someone +
  // hasn't registered yet → referral reward is waiting)
  const [pendingReferral, setPendingReferral] = useState(false);
  useEffect(() => {
    let cancelled = false;
    apiJson<ReferralInfo>('/api/player/referral')
      .then((data) => {
        if (!cancelled && data?.hasReferrer) setPendingReferral(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUpgrade = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const data = await apiJson<UpgradeResponse>('/api/auth/upgrade', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          pin,
          referralCode: referralCode.trim() || undefined,
        }),
      });
      if (typeof data.csrfToken === 'string') setCsrfToken(data.csrfToken);
      if (!data.player && typeof data.error === 'string') {
        // Anti-enumeration quirk of the endpoint: a taken email comes back as
        // 200 + { error }. Render the server copy instead of fake success.
        setError(data.error || 'Upgrade failed.');
        return;
      }
      setOpen(false);
      setDone('Account upgraded successfully! All progress preserved.');
      haptic('cash');
      await refresh();
    } catch (e) {
      setError(
        e instanceof ApiError ? e.message || 'Upgrade failed.' : 'Network error. Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <View style={{ gap: 8 }}>
        {/* Post-upgrade confirmation — visible only if refresh hasn't flipped
            the account to registered yet (e.g. offline refresh) */}
        {done ? (
          <View style={[styles.banner, styles.bannerEmerald]}>
            <Text style={styles.success}>{done}</Text>
          </View>
        ) : null}
        {/* Referral Reward Popup — only shows if guest was referred (web :45) */}
        {pendingReferral ? (
          <LinearGradient
            colors={EMERALD_BANNER_GRADIENT}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={[styles.banner, styles.bannerEmerald]}
          >
            <View style={styles.bannerRow}>
              <View style={styles.iconBoxEmerald}>
                <ShieldIcon size={20} color={theme.emerald400} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.bannerTitle, { color: theme.emerald300 }]}>
                  🎁 2,500 Chip Referral Reward Waiting!
                </Text>
                <Text style={styles.bannerBody}>
                  You were referred by a friend. Register your account to claim your 2,500 chip
                  reward + secure your progress.
                </Text>
              </View>
            </View>
          <LinearGradient
            colors={['#10B981', '#059669']}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={styles.ctaGradient}
          >
            <Pressable
              onPress={() => {
                haptic('tickOn');
                setOpen(true);
              }}
              style={({ pressed }) => [styles.ctaInner, pressed && styles.pressed]}
              accessibilityLabel="Register to claim"
            >
              <UserPlusIcon size={14} color="#FFFFFF" />
              <Text style={[styles.ctaText, { color: '#FFFFFF' }]}>Register to Claim</Text>
            </Pressable>
          </LinearGradient>
          </LinearGradient>
        ) : null}

        {/* Standard Guest Upgrade Banner — web guest-upgrade :73-97 */}
        <LinearGradient
          colors={light ? AMBER_BANNER_GRADIENT_LIGHT : AMBER_BANNER_GRADIENT_DARK}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={[styles.banner, styles.bannerAmber]}
        >
          <View style={styles.bannerRow}>
            <View style={styles.iconBoxAmber}>
              <ShieldIcon size={20} color={theme.amber400} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.bannerTitle, { color: theme.amber300 }]}>
                You're playing as a Guest
              </Text>
              <Text style={styles.bannerBody}>
                Upgrade to a registered account to secure your progress. All chips, stats, cosmetics,
                and friends carry over.
              </Text>
            </View>
          </View>
          {/* web :88-95 — px-4 py-2 r14 amber gradient CTA, text-xs bold,
              UserPlus w-3.5 + "Upgrade Now"; light keeps the SAME gradient but
              text-white remaps to #0F172A (globals.css :394) */}
          <LinearGradient
            colors={AMBER_CTA_GRADIENT}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={[styles.ctaGradient, styles.ctaBorderAmber]}
          >
            <Pressable
              onPress={() => {
                haptic('tickOn');
                setOpen(true);
              }}
              style={({ pressed }) => [styles.ctaInner, pressed && styles.pressed]}
              accessibilityLabel="Upgrade Now"
            >
              <UserPlusIcon size={14} color={light ? '#0F172A' : '#FFFFFF'} />
              <Text style={[styles.ctaText, { color: light ? '#0F172A' : '#FFFFFF' }]}>
                Upgrade Now
              </Text>
            </Pressable>
          </LinearGradient>
        </LinearGradient>
      </View>
    );
  }

  return (
    <Panel>
      <View style={styles.openHeader}>
        <MicroLabel>Upgrade to Registered Account</MicroLabel>
        <Pressable onPress={() => setOpen(false)} hitSlop={12}>
          <Text style={styles.closeText}>✕</Text>
        </Pressable>
      </View>

      <View style={styles.infoBox}>
        <Text style={styles.infoText}>
          <Text style={styles.infoStrong}>Your progress is safe. </Text>
          All chips, stats, cosmetics, streaks, friends, and clan memberships carry over. You keep
          your NAAGMONEY tag. Just add an email and password to secure your account.
        </Text>
      </View>

      <View style={{ gap: 10 }}>
        <View style={{ gap: 4 }}>
          <MicroLabel>Display Name</MicroLabel>
          <TextInput
            style={styles.input}
            placeholder="ViperStrike"
            placeholderTextColor={theme.mutedForeground}
            maxLength={20}
            value={name}
            onChangeText={setName}
          />
        </View>
        <View style={{ gap: 4 }}>
          <MicroLabel>Email</MicroLabel>
          <TextInput
            style={styles.input}
            placeholder="you@arena.gg"
            placeholderTextColor={theme.mutedForeground}
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
        </View>
        <View style={{ gap: 4 }}>
          <MicroLabel>Password (min 6)</MicroLabel>
          <TextInput
            style={styles.input}
            placeholder="••••••••"
            placeholderTextColor={theme.mutedForeground}
            autoCapitalize="none"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
        </View>
        <View style={{ gap: 4 }}>
          <MicroLabel>Security PIN (6 digits)</MicroLabel>
          <TextInput
            style={styles.input}
            placeholder="e.g. 123456"
            placeholderTextColor={theme.mutedForeground}
            keyboardType="number-pad"
            maxLength={6}
            value={pin}
            onChangeText={(v) => setPin(v.replace(/\D/g, ''))}
          />
        </View>
        <View style={{ gap: 4 }}>
          <MicroLabel>Referral Code (optional)</MicroLabel>
          <TextInput
            style={styles.input}
            placeholder="e.g. VIP-ABC123"
            placeholderTextColor={theme.mutedForeground}
            autoCapitalize="characters"
            maxLength={20}
            value={referralCode}
            onChangeText={(v) => setReferralCode(v.trim().toUpperCase())}
          />
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable
          onPress={() => void handleUpgrade()}
          disabled={busy || !name.trim() || !email.trim() || !password}
          style={({ pressed }) => [styles.ctaInner, styles.ctaWide, busy && { opacity: 0.5 }, pressed && styles.pressed]}
          accessibilityLabel="Upgrade and secure account"
        >
          <Text style={[styles.ctaText, { color: light ? '#0F172A' : '#FFFFFF' }]}>
            {busy ? 'Upgrading…' : 'Upgrade & Secure Account'}
          </Text>
        </Pressable>
        <GhostButton label="Cancel" onPress={() => setOpen(false)} style={{ flex: 1 }} />
      </View>

      {/* Social login — quick alternative */}
      <View style={styles.socialBlock}>
        <MicroLabel>Or quick sign-up with</MicroLabel>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {SOCIAL_PROVIDERS.map((provider) => (
            <Pressable
              key={provider}
              style={({ pressed }) => [styles.socialBtn, pressed && styles.pressed]}
              onPress={() => {
                // STAY-IN-APP (same flow as the login screen): native opens an
                // in-app auth session and the AuthProvider deep-link handler
                // redeems the exchange code from ANY screen.
                startOAuth(provider);
              }}
            >
              <Text style={styles.socialBtnText}>
                {provider === 'google'
                  ? 'Google'
                  : provider === 'facebook'
                    ? 'Facebook'
                    : 'Apple'}
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.socialNote}>
          Social login creates a <Text style={styles.socialNoteStrong}>new account</Text> — guest
          progress won't carry over. Use the email form above to preserve everything.
        </Text>
      </View>
    </Panel>
  );
}

// Gradient color arrays (LinearGradient props can't live in StyleSheet — its
// values are typed as text/view styles).
// dark: from-amber-950/40 via-slate-900 to-bronze-dark/40 · light
// globals.css :299 — ivory #FFF→#FFFDF5→#FEF3C7 (135deg ≈ horizontal for a
// wide, short banner).
const AMBER_BANNER_GRADIENT_LIGHT = ['#FFFFFF', '#FFFDF5', '#FEF3C7'] as const;
const AMBER_BANNER_GRADIENT_DARK = ['rgba(69,26,3,0.4)', '#0F172A', 'rgba(74,58,38,0.4)'] as const;
// web has NO light rule for from-emerald-950 gradients (only from-amber-950 /
// from-bronze-dark / from-pink-950 / from-orange-950) — dark gradient stays in
// both modes (globals.css :299-341).
const EMERALD_BANNER_GRADIENT = ['rgba(2,44,34,0.4)', '#0F172A', 'rgba(2,44,34,0.4)'] as const;
// web :91 — bg-gradient-to-r from-amber-500 to-amber-600 (both modes; light
// keeps the SAME gradient, text-white remaps to #0F172A per globals.css :394).
const AMBER_CTA_GRADIENT = ['#F59E0B', '#D97706'] as const;

function makeStyles() {
  const light = getThemeMode() === 'light';

  return StyleSheet.create({
  // web guest-upgrade :73 — p-4 rounded-2xl border-amber-500/30
  banner: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12, // web flex-col gap-3
    overflow: 'hidden',
  },
  bannerAmber: {
    borderColor: light ? '#F5A33E' : 'rgba(245,158,11,0.3)',
    ...(light ? { shadowColor: '#F5A33E', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 2 } : {}),
  },
  bannerEmerald: {
    borderColor: 'rgba(16,185,129,0.4)', // border-emerald-500/40 — no light remap
  },
  // web :75 — flex items-center gap-3 min-w-0
  bannerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // web :76 — w-10 h-10 rounded-xl bg-amber-500/15 border-amber-500/30
  // (light: bg-amber-500/15 → #FEF3C7 + border #FCD34D)
  iconBoxAmber: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: light ? '#FEF3C7' : 'rgba(245,158,11,0.15)',
    borderWidth: 1,
    borderColor: light ? '#FCD34D' : 'rgba(245,158,11,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  iconBoxEmerald: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: light ? '#ECFDF5' : 'rgba(16,185,129,0.15)',
    borderWidth: 1,
    borderColor: light ? '#6EE7B7' : 'rgba(16,185,129,0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  // web :80 — text-sm font-bold (lh 20)
  bannerTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700' },
  // web :83 — text-xs text-slate-400 mt-0.5 (lh 16)
  bannerBody: { color: theme.slate400, fontSize: 12, lineHeight: 16, marginTop: 2 },
  // web :91 — px-4 py-2 r14 text-xs bold gradient CTA (LinearGradient shell
  // + inner Pressable so the gradient + border live on the box, not the label)
  ctaGradient: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  ctaBorderAmber: { borderColor: '#F59E0B' },
  ctaInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  ctaWide: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: light ? '#F5A33E' : '#F59E0B', borderWidth: 1, borderColor: light ? '#D97706' : '#D97706' },
  ctaText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  openHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  closeText: { color: theme.slate500, fontSize: 16, padding: 6 }, // web text-slate-500
  // web :143 — rounded-xl bg-slate-950/60 border-slate-800/60
  infoBox: {
    backgroundColor: light ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 12,
  },
  infoText: { color: theme.slate400, fontSize: 11, lineHeight: 16 },
  infoStrong: { color: theme.slate300, fontWeight: '700' },
  // web :162 — rounded-lg bg-slate-950/60 border-slate-700/60 text-sm
  input: {
    backgroundColor: light ? '#FFFFFF' : 'rgba(2,6,23,0.6)',
    borderWidth: 1,
    borderColor: light ? '#CBD5E1' : 'rgba(51,65,85,0.6)',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: theme.foreground,
    fontSize: 14,
  },
  error: { color: theme.red400, fontSize: 11 }, // web text-red-400
  success: { color: theme.emerald400, fontSize: 11 },
  socialBlock: {
    borderTopWidth: 1,
    borderTopColor: theme.border,
    paddingTop: 10,
    gap: 8,
  },
  socialBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: light ? '#F8FAFC' : 'rgba(2,6,23,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  socialBtnText: { color: theme.slate200, fontSize: 12, fontWeight: '700' },
  socialNote: { color: theme.slate400, fontSize: 11, lineHeight: 15 },
  socialNoteStrong: { color: theme.amber400, fontWeight: '700' }, // web amber-400
  pressed: { opacity: 0.85 },
  });
}

export default GuestUpgradeBanner;
