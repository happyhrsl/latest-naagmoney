// ============================================================================
// EmailVerificationBanner.tsx — native port of the web player-profile
// EmailVerificationBanner: unverified-email notice + resend.
//   POST /api/auth/send-verification  (server rate limit: 1 per 60s → 429
//   "Too many requests. Try again in N seconds." — surfaced verbatim)
// On native the emailed link opens on the NaagMoney website (browser), so
// after sending we show web's "Check your email!" wording plus both web
// affordances: a paste-token shortcut (web handleVerify → POST
// /api/auth/verify-email { token }) and a RECHECK action that re-pulls
// GET /api/auth/me (web's equivalent is reloading the page after clicking).
// Field names from /api/auth/me: player.email / player.emailVerified.
// ============================================================================

import React, { useEffect, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import { ApiError, apiJson } from '@/lib/api';
import { theme, GhostButton, useStyles } from '@/components/ui';
import { MONO } from '@/lib/fonts';
import { EMAIL_VERIFY_BONUS } from '@/lib/game-config';
import { haptic } from '@/lib/haptics';

interface SendVerificationResponse {
  sent: boolean;
}

// POST /api/auth/verify-email response (route.ts: verified/bonusGranted/
// bonusChips; errors are { error } → surfaced via ApiError.message).
interface VerifyEmailResponse {
  verified?: boolean;
  bonusGranted?: boolean;
  bonusChips?: number;
}

// Web styles the token input font-mono — Geist Mono via the shared font set.
const TOKEN_FONT = MONO;

export function EmailVerificationBanner({
  refresh,
}: {
  refresh: () => Promise<void>;
}) {
  const styles = useStyles(makeStyles);
  const [phase, setPhase] = useState<'idle' | 'sent' | 'verifying' | 'verified'>('idle');
  const [tokenInput, setTokenInput] = useState('');
  const [rechecking, setRechecking] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Web toasts auto-dismiss → inline notice auto-clears (native toast parity).
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  const send = async () => {
    setErrMsg(null);
    try {
      await apiJson<SendVerificationResponse>('/api/auth/send-verification', {
        method: 'POST',
      });
      setPhase('sent');
      haptic('tickOn');
    } catch (e) {
      setErrMsg(e instanceof ApiError ? e.message || 'Failed to send.' : 'Network error.');
    }
  };

  // Web handleVerify parity: trim → POST /api/auth/verify-email { token } →
  // bonus-aware toast copy → onRefresh().
  const verify = async () => {
    const t = tokenInput.trim();
    if (!t) return; // web no-ops on an empty input
    setErrMsg(null);
    setPhase('verifying');
    try {
      const data = await apiJson<VerifyEmailResponse>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: t }),
      });
      setPhase('verified');
      // Web toast copy, surfaced inline (native toast parity).
      setNotice(
        data.bonusGranted && data.bonusChips
          ? `Email verified! +${data.bonusChips} chips bonus!`
          : 'Email verified!',
      );
      haptic('tickOn');
    } catch (e) {
      setErrMsg(e instanceof ApiError ? e.message || 'Verification failed.' : 'Network error.');
      setPhase('sent');
      return;
    }
    // Web calls onRefresh() after the success toast — same refresh the
    // RECHECK button uses; the parent unmounts this banner once
    // player.emailVerified flips.
    await refresh();
  };

  const recheck = async () => {
    setErrMsg(null);
    setRechecking(true);
    try {
      // If verification completed on the website, refresh() flips
      // player.emailVerified → the parent unmounts this banner.
      await refresh();
    } finally {
      setRechecking(false);
    }
  };

  // Web step === 'verified' — green banner; the toast copy clears after 4s.
  if (phase === 'verified') {
    return (
      <View style={styles.verifiedBanner}>
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        <Text style={styles.verifiedText}>
          {'Email verified — full account features unlocked.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.banner}>
      <Text style={styles.bannerText}>
        {'Email not verified. Verify to earn '}
        <Text style={styles.bonusText}>+{EMAIL_VERIFY_BONUS} chip bonus</Text>
        {'.'}
      </Text>

      {phase === 'idle' ? (
        <Pressable
          style={styles.linkBtn}
          onPress={() => void send()}
        >
          <Text style={styles.linkText}>Send Verification</Text>
        </Pressable>
      ) : (
        <View style={{ gap: 8 }}>
          {/* Web :222 — sent-state body copy (P11): the "Verification token
              sent!" title is toast-only on the web, so the banner shows just
              this one line. */}
          <Text style={styles.sentBody}>
            {'Check your email! (or paste the token below for dev testing)'}
          </Text>

          {/* Paste-token shortcut — web handleVerify parity (POST /api/auth/verify-email). */}
          <View style={styles.verifyRow}>
            <TextInput
              style={[styles.tokenInput, { fontFamily: TOKEN_FONT }]}
              value={tokenInput}
              onChangeText={setTokenInput}
              placeholder="Paste token here…"
              placeholderTextColor={theme.mutedForeground}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              style={({ pressed }) => [
                styles.verifyBtn,
                pressed && styles.pressed,
                phase === 'verifying' && styles.verifyBtnDisabled,
              ]}
              onPress={() => void verify()}
              disabled={phase === 'verifying'}
            >
              <Text style={styles.verifyBtnText}>
                {phase === 'verifying' ? 'Verifying…' : 'Verify'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.actionsRow}>
            <Pressable style={styles.linkBtn} onPress={() => void send()}>
              <Text style={styles.linkText}>Resend</Text>
            </Pressable>
            <GhostButton
              label={rechecking ? 'CHECKING…' : 'RECHECK STATUS'}
              onPress={() => void recheck()}
            />
          </View>
        </View>
      )}

      {errMsg ? <Text style={styles.error}>{errMsg}</Text> : null}
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  // web :203 — bg-amber-500/10 border-amber-500/30 rounded-xl px-3 py-2
  banner: {
    backgroundColor: 'rgba(245,158,11,0.1)',
    borderColor: 'rgba(245,158,11,0.3)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  // web :206 — text-[11px] text-amber-300 font-medium
  bannerText: { color: theme.amber300, fontSize: 11, fontWeight: '500', lineHeight: 15 },
  bonusText: { color: theme.emerald400, fontWeight: '700' }, // web text-emerald-400
  linkBtn: { alignSelf: 'flex-start', paddingVertical: 6, minHeight: 44, justifyContent: 'center' },
  linkText: {
    color: theme.amber400, // web text-amber-400
    fontSize: 11,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  sentBody: { color: theme.slate400, fontSize: 11, lineHeight: 15 },
  verifyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // web :229 — bg-slate-950 border-slate-800 rounded-md px-2 py-1 text-[11px] text-slate-200 font-mono
  tokenInput: {
    flex: 1,
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    minHeight: 44, // touch floor (web field is compact)
    color: theme.slate200,
    fontSize: 11,
  },
  // web :234 — bg-amber-500/20 border-amber-500/30 rounded-md px-2.5 py-1 text-[11px] font-semibold text-amber-300
  verifyBtn: {
    minHeight: 44, // touch floor
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    backgroundColor: 'rgba(245,158,11,0.2)',
    borderColor: 'rgba(245,158,11,0.3)',
    justifyContent: 'center',
  },
  verifyBtnDisabled: { opacity: 0.5 },
  verifyBtnText: { color: theme.amber300, fontSize: 11, fontWeight: '600' },
  pressed: { opacity: 0.85 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  error: { color: theme.red400, fontSize: 11 }, // web text-red-400
  // web :195 — bg-emerald-500/10 border-emerald-500/30 rounded-xl px-3 py-2
  verifiedBanner: {
    backgroundColor: 'rgba(16,185,129,0.1)',
    borderColor: 'rgba(16,185,129,0.3)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  // web :197 — text-[11px] text-emerald-300 font-medium
  verifiedText: { color: theme.emerald300, fontSize: 11, fontWeight: '500', lineHeight: 15 },
  notice: { color: theme.emerald300, fontSize: 11, fontWeight: '700' },
  });
}

export default EmailVerificationBanner;
