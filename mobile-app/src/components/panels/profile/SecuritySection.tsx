// ============================================================================
// SecuritySection.tsx — native port of web player-profile/security.tsx
// (SecuritySettingsCard): change password + security PIN (set / change).
// Endpoints, validation copy and busy/disabled states mirror the web card:
//   POST /api/auth/change-password  { currentPassword, newPassword }
//   POST /api/auth/change-pin       { currentPin?, newPin }
// Guests (no email) render nothing — same rule as the web card.
// ============================================================================

import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Text } from '@/components/AppText';
import { ApiError, apiJson } from '@/lib/api';
import {
  theme,
  Panel,
  MicroLabel,
  GoldButton,
  GhostButton,
  Row,
  useStyles,
} from '@/components/ui';
import type { PlayerProfile } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';

interface ChangePasswordResponse {
  ok: boolean;
  firstPassword?: boolean;
}

interface ChangePinResponse {
  ok: boolean;
  message?: string;
}

export function SecuritySection({ player }: { player: PlayerProfile }) {
  const styles = useStyles(makeStyles);
  // Change password (web state: showChangePassword / cpCurrent / cpNew / cpBusy)
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [cpCurrent, setCpCurrent] = useState('');
  const [cpNew, setCpNew] = useState('');
  const [cpBusy, setCpBusy] = useState(false);
  const [cpError, setCpError] = useState<string | null>(null);
  const [cpSaved, setCpSaved] = useState(false);

  // Change PIN (web state: showChangePin / pinCurrent / pinNew / pinBusy)
  const [showChangePin, setShowChangePin] = useState(false);
  const [pinCurrent, setPinCurrent] = useState('');
  const [pinNew, setPinNew] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSaved, setPinSaved] = useState<string | null>(null);

  async function handleChangePassword() {
    // Same validation rules + error copy as the web form (HTML required /
    // minLength=6 mirror the server's 400 messages verbatim).
    if (!cpCurrent || !cpNew) {
      setCpError('Current and new password are required.');
      return;
    }
    if (cpNew.length < 6) {
      setCpError('New password must be at least 6 characters.');
      return;
    }
    setCpBusy(true);
    setCpError(null);
    try {
      await apiJson<ChangePasswordResponse>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: cpCurrent, newPassword: cpNew }),
      });
      setCpSaved(true);
      setShowChangePassword(false);
      setCpCurrent('');
      setCpNew('');
      haptic('tickOn');
    } catch (e) {
      setCpError(
        e instanceof ApiError ? e.message || 'Failed to change password.' : 'Network error.',
      );
    } finally {
      setCpBusy(false);
    }
  }

  async function handleChangePin() {
    if (!/^\d{6}$/.test(pinNew)) {
      setPinError('New Security PIN must be 6 digits.');
      return;
    }
    if (player.securityPin && !/^\d{6}$/.test(pinCurrent)) {
      setPinError('Current Security PIN (6 digits) is required.');
      return;
    }
    setPinBusy(true);
    setPinError(null);
    try {
      const data = await apiJson<ChangePinResponse>('/api/auth/change-pin', {
        method: 'POST',
        body: JSON.stringify({ currentPin: pinCurrent, newPin: pinNew }),
      });
      setPinSaved(data.message || 'Security PIN updated!');
      setShowChangePin(false);
      setPinCurrent('');
      setPinNew('');
      haptic('tickOn');
    } catch (e) {
      setPinError(
        e instanceof ApiError ? e.message || 'Failed to change PIN.' : 'Network error.',
      );
    } finally {
      setPinBusy(false);
    }
  }

  const cancelPassword = () => {
    setShowChangePassword(false);
    setCpCurrent('');
    setCpNew('');
    setCpError(null);
  };

  const cancelPin = () => {
    setShowChangePin(false);
    setPinCurrent('');
    setPinNew('');
    setPinError(null);
  };

  const isRegistered = !!player.email;
  if (!isRegistered) return null;

  return (
    <Panel>
      <Row
        left={<MicroLabel>SECURITY SETTINGS</MicroLabel>}
        right={
          <Text style={styles.pinStatus}>
            {player.securityPin ? '🔐 PIN Set' : '⚠️ No PIN'}
          </Text>
        }
      />

      {/* Password row / form */}
      {!showChangePassword ? (
        <Row
          left={
            <View style={{ gap: 2 }}>
              <Text style={styles.itemTitle}>Password</Text>
              <Text style={styles.itemSub}>Change your account password</Text>
            </View>
          }
          right={
            <Pressable
              style={({ pressed }) => [styles.chipBtn, styles.chipAmber, pressed && styles.pressed]}
              onPress={() => {
                haptic('tickOn');
                setCpError(null);
                setCpSaved(false);
                setShowChangePassword(true);
              }}
            >
              <Text style={[styles.chipText, { color: theme.amber300 }]}>Change</Text>
            </Pressable>
          }
        />
      ) : (
        <View style={{ gap: 8 }}>
          <TextInput
            style={styles.input}
            placeholder="Current password"
            placeholderTextColor={theme.mutedForeground}
            autoCapitalize="none"
            secureTextEntry
            value={cpCurrent}
            onChangeText={setCpCurrent}
          />
          <TextInput
            style={styles.input}
            placeholder="New password (min 6)"
            placeholderTextColor={theme.mutedForeground}
            autoCapitalize="none"
            secureTextEntry
            value={cpNew}
            onChangeText={setCpNew}
          />
          {cpError ? <Text style={styles.error}>{cpError}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <GoldButton
              label={cpBusy ? 'SAVING…' : 'UPDATE PASSWORD'}
              onPress={() => void handleChangePassword()}
              disabled={cpBusy}
              style={{ flex: 1 }}
            />
            <GhostButton label="CANCEL" onPress={cancelPassword} style={{ flex: 1 }} />
          </View>
        </View>
      )}
      {cpSaved && !showChangePassword ? (
        <Text style={styles.success}>Password changed successfully!</Text>
      ) : null}

      {/* Security PIN row / form */}
      {!showChangePin ? (
        <Row
          left={
            <View style={{ gap: 2 }}>
              <Text style={styles.itemTitle}>Security PIN</Text>
              <Text style={styles.itemSub}>
                {player.securityPin
                  ? 'Used for password recovery. Keep it safe!'
                  : 'Set a 6-digit PIN to enable password recovery.'}
              </Text>
            </View>
          }
          right={
            <Pressable
              style={({ pressed }) => [styles.chipBtn, styles.chipEmerald, pressed && styles.pressed]}
              onPress={() => {
                haptic('tickOn');
                setPinError(null);
                setPinSaved(null);
                setShowChangePin(true);
              }}
            >
              <Text style={[styles.chipText, { color: theme.emerald300 }]}>
                {player.securityPin ? 'Change PIN' : 'Set PIN'}
              </Text>
            </Pressable>
          }
        />
      ) : (
        <View style={{ gap: 8 }}>
          {player.securityPin ? (
            <View style={{ gap: 4 }}>
              <MicroLabel>Current PIN</MicroLabel>
              <TextInput
                style={styles.input}
                placeholder="Enter current 6-digit PIN"
                placeholderTextColor={theme.mutedForeground}
                keyboardType="number-pad"
                maxLength={6}
                value={pinCurrent}
                onChangeText={(v) => setPinCurrent(v.replace(/\D/g, ''))}
              />
            </View>
          ) : null}
          <View style={{ gap: 4 }}>
            <MicroLabel>New PIN (6 digits)</MicroLabel>
            <TextInput
              style={styles.input}
              placeholder="Enter new 6-digit PIN"
              placeholderTextColor={theme.mutedForeground}
              keyboardType="number-pad"
              maxLength={6}
              value={pinNew}
              onChangeText={(v) => setPinNew(v.replace(/\D/g, ''))}
            />
          </View>
          {pinError ? <Text style={styles.error}>{pinError}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <GoldButton
              label={pinBusy ? 'SAVING…' : player.securityPin ? 'UPDATE PIN' : 'SET PIN'}
              onPress={() => void handleChangePin()}
              disabled={pinBusy}
              style={{ flex: 1 }}
            />
            <GhostButton label="CANCEL" onPress={cancelPin} style={{ flex: 1 }} />
          </View>
        </View>
      )}
      {pinSaved && !showChangePin ? <Text style={styles.success}>{pinSaved}</Text> : null}
    </Panel>
  );
}

function makeStyles() {
  return StyleSheet.create({
  pinStatus: { color: theme.slate500, fontSize: 11, fontWeight: '600' }, // web text-slate-500
  // web :153 — text-xs text-slate-300 font-semibold
  itemTitle: { color: theme.slate300, fontSize: 12, fontWeight: '600' },
  itemSub: { color: theme.slate500, fontSize: 11 }, // web text-[11px] text-slate-500
  // web :103 — px-3 py-1.5 text-[11px] font-bold rounded-lg
  chipBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipAmber: { backgroundColor: 'rgba(245,158,11,0.1)', borderColor: 'rgba(245,158,11,0.3)' }, // web bg-amber-500/10 border-amber-500/30
  chipEmerald: { backgroundColor: 'rgba(16,185,129,0.1)', borderColor: 'rgba(16,185,129,0.3)' }, // web bg-emerald-500/10 border-emerald-500/30
  chipText: { fontSize: 11, fontWeight: '700' },
  // web :117 — bg-slate-950/60 border-slate-700/60 text-xs text-white rounded-lg px-2.5 py-1.5
  input: {
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderWidth: 1,
    borderColor: 'rgba(51,65,85,0.6)',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 44, // touch floor (web field is compact; keep tappable height)
    color: theme.foreground,
    fontSize: 12,
  },
  pressed: { opacity: 0.85 },
  error: { color: theme.red400, fontSize: 11 }, // web text-red-400
  success: { color: theme.emerald400, fontSize: 11 }, // web text-emerald-400
  });
}

export default SecuritySection;
