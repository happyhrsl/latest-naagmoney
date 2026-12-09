// ============================================================================
// IdentityEditor.tsx — native port of web player-profile/identity-editor.tsx
// ("Handshake Registration Protocol"): Challenger Handle (30-day cooldown),
// Faction Region picker (7-day cooldown), preset avatar emblem, and Creator
// Social Channels with bio-code ownership verification.
// Endpoints mirror the web editor:
//   PUT  /api/player               { name, country, avatar }
//   POST /api/player/social-verify { action: check | generate | confirm | remove }
// ============================================================================

import React, { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Text } from '@/components/AppText';
import * as Clipboard from 'expo-clipboard';
import { ApiError, apiJson } from '@/lib/api';
import { COUNTRIES } from '@/lib/game-config';
import { theme, GoldButton, GhostButton, MicroLabel, toast, useStyles } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import type { PlayerProfile } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';

// ---------------------------------------------------------------------------
// PRESET_AVATARS (verbatim from the web identity editor)
// ---------------------------------------------------------------------------
const PRESET_AVATARS = [
  { id: 'av-viper', label: 'Venomous Viper', emoji: '🐍' },
  { id: 'av-skull', label: 'Syndicate Skull', emoji: '🏴‍☠️' },
  { id: 'av-invader', label: 'Pixel Invader', emoji: '👾' },
  { id: 'av-sentinel', label: 'Cyber Sentinel', emoji: '🤖' },
  { id: 'av-king', label: 'Midas King', emoji: '👑' },
  { id: 'av-storm', label: 'Storm Surge', emoji: '⚡' },
  { id: 'av-fury', label: 'Crimson Fury', emoji: '🔥' },
  { id: 'av-nebula', label: 'Cosmic Nebula', emoji: '🌌' },
];

// ---------------------------------------------------------------------------
// Social verification (one platform's full flow)
// ---------------------------------------------------------------------------
type SocialPlatform = 'instagram' | 'youtube' | 'twitch';
type VerifyStage =
  | 'idle'
  | 'checking'
  | 'found'
  | 'not_found'
  | 'code_shown'
  | 'confirming'
  | 'verified';

interface PlatformConfig {
  label: string;
  placeholder: string;
  maxLength: number;
  sanitize: (v: string) => string;
  color: string;
  profileUrl: (v: string) => string;
}

const PLATFORM_CONFIG: Record<SocialPlatform, PlatformConfig> = {
  instagram: {
    label: '📸 Instagram Handle',
    placeholder: 'username (no @)',
    maxLength: 30,
    sanitize: (v) => v.replace(/[^a-zA-Z0-9._]/g, ''),
    color: theme.pink400, // web text-pink-400
    profileUrl: (v) => `https://instagram.com/${v}`,
  },
  youtube: {
    label: '🎥 YouTube Channel',
    placeholder: '@channel or URL',
    maxLength: 100,
    sanitize: (v) => v,
    color: theme.red400, // web text-red-400
    profileUrl: (v) => (v.startsWith('http') ? v : `https://youtube.com/@${v.replace('@', '')}`),
  },
  twitch: {
    label: '📱 Twitch Handle',
    placeholder: 'username',
    maxLength: 25,
    sanitize: (v) => v.replace(/[^a-zA-Z0-9_]/g, ''),
    color: theme.bronze,
    profileUrl: (v) => `https://twitch.tv/${v}`,
  },
};

interface SocialVerifyResponse {
  exists?: boolean;
  displayName?: string;
  code?: string;
  verified?: boolean;
  error?: string;
}

function SocialVerifyField({
  platform,
  currentValue,
  currentVerified,
  onChanged,
}: {
  platform: SocialPlatform;
  currentValue: string | null;
  currentVerified: boolean;
  onChanged: () => void;
}) {
  const styles = useStyles(makeStyles);
  const config = PLATFORM_CONFIG[platform];
  const [input, setInput] = useState('');
  const [stage, setStage] = useState<VerifyStage>(currentVerified ? 'verified' : 'idle');
  const [verifyCode, setVerifyCode] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);

  const runCheck = async () => {
    setStage('checking');
    setBusy(true);
    setErrorMsg('');
    try {
      const data = await apiJson<SocialVerifyResponse>('/api/player/social-verify', {
        method: 'POST',
        body: JSON.stringify({ action: 'check', platform, username: input }),
      });
      if (data.exists) {
        setDisplayName(data.displayName || input);
        setStage('found');
      } else {
        setErrorMsg(data.error || 'Account not found.');
        setStage('not_found');
      }
    } catch {
      setErrorMsg('Network error. Try again.');
      setStage('not_found');
    } finally {
      setBusy(false);
    }
  };

  const runGenerate = async () => {
    setStage('checking');
    setBusy(true);
    setErrorMsg('');
    try {
      const data = await apiJson<SocialVerifyResponse>('/api/player/social-verify', {
        method: 'POST',
        body: JSON.stringify({ action: 'generate', platform, username: input }),
      });
      if (data.code) {
        setVerifyCode(data.code);
        setStage('code_shown');
      } else {
        setErrorMsg(data.error || 'Failed to generate code.');
        setStage('not_found');
      }
    } catch {
      setErrorMsg('Network error. Try again.');
      setStage('not_found');
    } finally {
      setBusy(false);
    }
  };

  const runConfirm = async () => {
    setStage('confirming');
    setErrorMsg('');
    try {
      const data = await apiJson<SocialVerifyResponse>('/api/player/social-verify', {
        method: 'POST',
        body: JSON.stringify({
          action: 'confirm',
          platform,
          username: input,
          code: verifyCode,
        }),
      });
      if (data.verified) {
        setStage('verified');
        onChanged();
      } else {
        setErrorMsg(data.error || 'Verification failed.');
        setStage('code_shown');
      }
    } catch {
      setErrorMsg('Network error. Try again.');
      setStage('code_shown');
    }
  };

  const removeLink = async () => {
    try {
      await apiJson('/api/player/social-verify', {
        method: 'POST',
        body: JSON.stringify({ action: 'remove', platform }),
      });
    } catch {
      /* ignore — same as the web field */
    }
    setStage('idle');
    setInput('');
    setVerifyCode('');
    onChanged();
  };

  const copyCode = async () => {
    try {
      await Clipboard.setStringAsync(verifyCode);
      haptic('tickOn');
    } catch {
      /* clipboard unavailable */
    }
  };

  // Already verified — show saved state
  if (stage === 'verified' && currentValue) {
    return (
      <View style={{ gap: 4 }}>
        <Text style={[styles.socialLabel, { color: config.color }]}>{config.label}</Text>
        <View style={styles.socialSavedRow}>
          <Pressable
            style={styles.socialLinkWrap}
            onPress={() => void Linking.openURL(config.profileUrl(currentValue))}
          >
            <Text style={[styles.socialLink, { color: config.color }]}>@{currentValue}</Text>
            <View style={[styles.miniBadge, { backgroundColor: `${theme.emerald400}1A`, borderColor: `${theme.emerald400}33` }]}>
              <Text style={[styles.miniBadgeText, { color: theme.emerald400 }]}>VERIFIED</Text>
            </View>
          </Pressable>
          <Pressable hitSlop={10} onPress={() => void removeLink()}>
            <Text style={styles.removeText}>✕</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // Has unverified existing value
  if (stage === 'idle' && currentValue && !currentVerified) {
    return (
      <View style={{ gap: 4 }}>
        <Text style={[styles.socialLabel, { color: config.color }]}>{config.label}</Text>
        <View style={styles.socialSavedRow}>
          <View style={styles.socialLinkWrap}>
            <Text style={[styles.socialSavedHandle, { color: theme.slate300 }]}>
              @{currentValue}
            </Text>
            <View style={[styles.miniBadge, { backgroundColor: `${theme.amber400}1A`, borderColor: `${theme.amber400}33` }]}>
              <Text style={[styles.miniBadgeText, { color: theme.amber400 }]}>UNVERIFIED</Text>
            </View>
          </View>
          <Pressable hitSlop={10} onPress={() => void removeLink()}>
            <Text style={styles.removeText}>🗑</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  // Active verification flow
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.socialLabel, { color: config.color }]}>{config.label}</Text>
      <View style={styles.socialInputRow}>
        <TextInput
          style={[styles.input, { flex: 1, borderColor: `${config.color}4D` }]}
          value={input}
          onChangeText={(v) => {
            setInput(config.sanitize(v));
            setErrorMsg('');
            if (stage === 'found' || stage === 'code_shown') {
              setStage('idle');
            }
          }}
          placeholder={config.placeholder}
          placeholderTextColor={theme.mutedForeground}
          maxLength={config.maxLength}
          editable={stage !== 'checking' && stage !== 'confirming' && stage !== 'code_shown'}
          autoCapitalize="none"
        />
        {stage === 'idle' && input.length >= 2 ? (
          <Pressable
            style={({ pressed }) => [styles.checkBtn, { backgroundColor: config.color }, pressed && styles.pressed]}
            onPress={() => void runCheck()}
            disabled={busy}
          >
            <Text style={styles.checkBtnText}>Check</Text>
          </Pressable>
        ) : null}
        {stage === 'not_found' ? (
          <Pressable
            style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
            onPress={() => void runCheck()}
          >
            <Text style={styles.retryText}>↻</Text>
          </Pressable>
        ) : null}
        {stage === 'checking' ? <ActivityIndicator color={theme.mutedForeground} /> : null}
      </View>

      {errorMsg && stage === 'not_found' ? (
        <Text style={styles.socialError}>⚠️ {errorMsg}</Text>
      ) : null}

      {/* Account found — show generate code button */}
      {stage === 'found' ? (
        <View style={styles.foundBox}>
          <Text style={styles.foundText}>
            ✓ Account found: <Text style={styles.foundName}>{displayName}</Text>
          </Text>
          <GoldButton
            label={busy ? 'WORKING…' : 'GET VERIFICATION CODE'}
            small
            onPress={() => void runGenerate()}
            disabled={busy}
          />
        </View>
      ) : null}

      {/* Code shown — user needs to add to bio */}
      {stage === 'code_shown' || stage === 'confirming' ? (
        <View style={styles.codeBox}>
          <Text style={styles.codeStep}>Step 1: Copy this code</Text>
          <View style={styles.codeRow}>
            <Text style={styles.codeText} selectable>
              {verifyCode}
            </Text>
            <Pressable style={({ pressed }) => [styles.copyBtn, pressed && styles.pressed]} onPress={() => void copyCode()}>
              <Text style={styles.copyBtnText}>Copy</Text>
            </Pressable>
          </View>
          <Text style={styles.codeStep2}>
            Step 2: Add it to your {platform} bio/description, save, then:
          </Text>
          <Pressable
            style={({ pressed }) => [
              styles.confirmBtn,
              { backgroundColor: config.color },
              stage === 'confirming' && styles.confirmDisabled,
              pressed && styles.pressed,
            ]}
            disabled={stage === 'confirming'}
            onPress={() => void runConfirm()}
          >
            <Text style={styles.confirmText}>
              {stage === 'confirming' ? 'Checking bio...' : '✓ Confirm Ownership'}
            </Text>
          </Pressable>
          {errorMsg ? <Text style={styles.socialError}>{errorMsg}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// IdentityEditor
// ---------------------------------------------------------------------------
function cooldownRemainingText(changedAt: string | null, cooldownDays: number): string | null {
  if (!changedAt) return null;
  const cooldownMs = cooldownDays * 24 * 60 * 60 * 1000;
  const elapsed = Date.now() - new Date(changedAt).getTime();
  if (elapsed >= cooldownMs) return null;
  const remainingMs = cooldownMs - elapsed;
  const d = Math.floor(remainingMs / 86_400_000);
  const h = Math.floor((remainingMs % 86_400_000) / 3_600_000);
  return d > 0 ? `${d}d ${h}h remaining` : `${h}h remaining`;
}

export function IdentityEditor({
  player,
  refresh,
  onClose,
}: {
  player: PlayerProfile;
  refresh: () => Promise<void>;
  onClose: () => void;
}) {
  const styles = useStyles(makeStyles);
  const [newName, setNewName] = useState(player.name);
  const [selectedCountry, setSelectedCountry] = useState(player.country || 'US');
  const [selectedAvatar, setSelectedAvatar] = useState(player.avatar || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const nameCooldownText = cooldownRemainingText(
    typeof player.nameChangedAt === 'string' ? player.nameChangedAt : null,
    30,
  );
  const countryCooldownText = cooldownRemainingText(
    typeof player.countryChangedAt === 'string' ? player.countryChangedAt : null,
    7,
  );

  const isImageAvatar = selectedAvatar.startsWith('data:') || selectedAvatar.startsWith('http');
  const country = COUNTRIES.find((c) => c.code === selectedCountry);

  const handleSave = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      setError('Nickname cannot be empty!');
      return;
    }
    if (trimmed.length > 20) {
      setError('Nickname must be 20 characters or less.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // '' clears the avatar (falls back to equipped skin emoji), a preset
      // emoji persists, and an unchanged long OAuth URL sends undefined
      // (= no change). Server caps avatar strings at 8 chars.
      await apiJson('/api/player', {
        method: 'PUT',
        body: JSON.stringify({
          name: trimmed,
          country: selectedCountry,
          avatar: selectedAvatar.length <= 8 ? selectedAvatar : undefined,
        }),
      });
      haptic('cash');
      playSfx('click');
      await refresh();
      onClose();
      // Web :701-705 — success toast copy (P4).
      toast.success('Handshake secure! Profile & Social links saved successfully! 🔒');
    } catch (e) {
      setError(
        e instanceof ApiError
          ? e.message || 'Failed to save profile.'
          : 'Network error. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  const onSocialChange = () => {
    void refresh();
  };

  return (
    <View style={styles.editor}>
      <View style={styles.editorHeader}>
        <Text style={styles.editorTitle}>Handshake Registration Protocol</Text>
        <Text style={styles.editorSub}>
          Lock down your tournament handle and regional alignment.
        </Text>
      </View>

      {/* Challenger Handle */}
      <View style={{ gap: 4 }}>
        <MicroLabel>Challenger Handle</MicroLabel>
        <TextInput
          style={styles.input}
          value={newName}
          onChangeText={setNewName}
          maxLength={20}
          placeholder="Enter nickname"
          placeholderTextColor={theme.mutedForeground}
        />
        <Text style={styles.hint}>Max 20 characters. VM-XXXXXX tag is permanent.</Text>
        {nameCooldownText ? (
          <Text style={styles.cooldownText}>⏱ {nameCooldownText}</Text>
        ) : null}
      </View>

      {/* Faction Region (Flag) */}
      <View style={{ gap: 4 }}>
        <MicroLabel>Faction Region (Flag)</MicroLabel>
        <Pressable style={styles.pickerBtn} onPress={() => setPickerOpen(true)}>
          <Text style={styles.pickerValue}>
            {country ? `${country.flag}  ${country.name}` : selectedCountry}
          </Text>
        </Pressable>
        <Text style={styles.hint}>7-day change cooldown applies.</Text>
        {countryCooldownText ? (
          <Text style={styles.cooldownText}>⏱ {countryCooldownText}</Text>
        ) : null}
      </View>

      {/* Profile Avatar / Identity Emblem */}
      <View style={{ gap: 8 }}>
        <MicroLabel>Profile Avatar / Identity Emblem</MicroLabel>
        <View style={styles.avatarPreview}>
          {selectedAvatar ? (
            isImageAvatar ? (
              <Image source={{ uri: selectedAvatar }} style={styles.avatarImage} />
            ) : (
              <View style={{ alignItems: 'center', gap: 4 }}>
                <Text style={styles.avatarEmoji}>{selectedAvatar}</Text>
                <Text style={styles.avatarState}>Preset Selected</Text>
              </View>
            )
          ) : (
            <View style={{ alignItems: 'center', gap: 4 }}>
              <Text style={styles.avatarEmoji}>🐍</Text>
              <Text style={styles.avatarState}>Skin Default</Text>
              <Text style={styles.avatarHint}>Pick a preset emblem →</Text>
            </View>
          )}
        </View>
        {selectedAvatar ? (
          <GhostButton
            label="RESET TO SKIN DEFAULT"
            onPress={() => setSelectedAvatar('')}
          />
        ) : null}
        <MicroLabel>Choose Preset Emblem</MicroLabel>
        <View style={styles.presetGrid}>
          {PRESET_AVATARS.map((p) => {
            const isSelected = selectedAvatar === p.emoji;
            return (
              <Pressable
                key={p.id}
                style={[
                  styles.presetCell,
                  isSelected ? styles.presetCellSelected : styles.presetCellIdle,
                ]}
                onPress={() => {
                  haptic('tickOn');
                  setSelectedAvatar(p.emoji);
                }}
              >
                <Text style={styles.presetEmoji}>{p.emoji}</Text>
                <Text style={styles.presetLabel} numberOfLines={1}>
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Creator Social Channels — VERIFICATION REQUIRED */}
      <View style={{ gap: 10 }}>
        <MicroLabel>Creator Social Channels</MicroLabel>
        <SocialVerifyField
          platform="instagram"
          currentValue={player.instagram}
          currentVerified={player.instagramVerified}
          onChanged={onSocialChange}
        />
        <SocialVerifyField
          platform="youtube"
          currentValue={player.youtube}
          currentVerified={player.youtubeVerified}
          onChanged={onSocialChange}
        />
        <SocialVerifyField
          platform="twitch"
          currentValue={player.twitch}
          currentVerified={player.twitchVerified}
          onChanged={onSocialChange}
        />
        <View style={styles.socialWarn}>
          <Text style={styles.socialWarnText}>
            <Text style={styles.socialWarnStrong}>Verification required. </Text>
            Each account must be proven to exist AND belong to you via a bio code. Unverified links
            are not displayed publicly.
          </Text>
        </View>
      </View>

      {/* Identity change cooldown banner */}
      <View style={styles.cooldownBanner}>
        <Text style={styles.cooldownBannerText}>
          <Text style={styles.cooldownBannerTitle}>{'IDENTITY CHANGE COOLDOWN:'}{'\n'}</Text>
          Handle locked <Text style={styles.cooldownAmber}>30 days</Text>, Region locked{' '}
          <Text style={styles.cooldownAmber}>7 days</Text> after each change. VM-XXXXXX tag is
          always permanent.
        </Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.footerRow}>
        <GhostButton label="CANCEL" onPress={onClose} style={{ flex: 1 }} />
        <GoldButton
          label={saving ? 'SAVING…' : 'SAVE HANDLE & REGION'}
          onPress={() => void handleSave()}
          disabled={saving}
          style={{ flex: 2 }}
        />
      </View>

      {/* Country picker modal */}
      <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <View style={styles.pickerModal}>
          <MicroLabel>SELECT COUNTRY</MicroLabel>
          <FlatList
            data={COUNTRIES}
            keyExtractor={(c) => c.code}
            renderItem={({ item }) => (
              <Pressable
                style={styles.countryRow}
                onPress={() => {
                  setSelectedCountry(item.code);
                  setPickerOpen(false);
                  playSfx('click');
                }}
              >
                <Text style={styles.countryFlag}>{item.flag}</Text>
                <Text style={styles.countryName}>{item.name}</Text>
              </Pressable>
            )}
            keyboardShouldPersistTaps="handled"
          />
          <GhostButton label="CANCEL" onPress={() => setPickerOpen(false)} />
        </View>
      </Modal>
    </View>
  );
}

// ---------------------------------------------------------------------------

function makeStyles() {
  return StyleSheet.create({
  // web identity-editor :355 — border-gold/30 bg-slate-950/80 rounded-2xl p-5
  editor: {
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
    borderRadius: 16,
    padding: 16,
    gap: 16,
  },
  editorHeader: { gap: 3, borderBottomWidth: 1, borderBottomColor: theme.border, paddingBottom: 12 },
  editorTitle: { color: theme.foreground, fontSize: 16, fontWeight: '700' }, // web text-base font-bold text-white
  editorSub: { color: theme.slate400, fontSize: 12 },
  // web :381 — bg-slate-900 border-slate-800 text-white text-sm rounded-xl px-3.5 py-2
  input: {
    backgroundColor: theme.slate900,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 44, // touch floor (web field is compact)
    color: theme.foreground,
    fontSize: 14,
  },
  hint: { color: theme.slate500, fontSize: 11 }, // web text-slate-500
  cooldownText: { color: theme.amber400, fontSize: 11, fontWeight: '700' }, // web text-amber-400 font-bold
  pickerBtn: {
    backgroundColor: theme.slate900,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  pickerValue: { color: theme.foreground, fontSize: 14 },
  // web :424 — border-2 border-dashed rounded-2xl border-slate-800 bg-slate-900/40
  avatarPreview: {
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: theme.border,
    borderRadius: 16,
    backgroundColor: 'rgba(15,23,42,0.4)', // web bg-slate-900/40 (bg-slate-900 → theme.slate900)
    padding: 18,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  avatarImage: { width: 72, height: 72, borderRadius: 16 },
  avatarEmoji: { fontSize: 36 },
  avatarState: { color: theme.foreground, fontSize: 12, fontWeight: '700' },
  avatarHint: { color: theme.slate500, fontSize: 11 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // web :484 — rounded-xl border h-20 p-3
  presetCell: {
    width: '23%',
    flexGrow: 1,
    borderRadius: 12,
    borderWidth: 1,
    height: 80,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  presetCellSelected: { borderColor: theme.primary, backgroundColor: 'rgba(212,175,55,0.1)' }, // web border-gold bg-gold/10
  presetCellIdle: { borderColor: theme.border, backgroundColor: theme.cardAlt }, // web bg-slate-950/60
  presetEmoji: { fontSize: 22 },
  presetLabel: { color: theme.slate400, fontSize: 10, fontWeight: '600' },
  socialLabel: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  socialSavedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  socialLinkWrap: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  socialLink: { fontSize: 12, fontWeight: '700' },
  socialSavedHandle: { fontSize: 12, fontWeight: '600' },
  miniBadge: {
    borderRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  miniBadgeText: { fontSize: 9, fontWeight: '700' },
  removeText: { color: theme.slate500, fontSize: 14, padding: 6 },
  socialInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBtnText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  // web :202 — bg-slate-800 text-slate-300 rounded-xl
  retryBtn: {
    minHeight: 44,
    minWidth: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: theme.slate300, fontSize: 16, fontWeight: '700' },
  socialError: { color: theme.red400, fontSize: 10 }, // web text-[10px] text-red-400
  // web :218 — rounded-lg bg-emerald-500/5 border-emerald-500/10 p-2
  foundBox: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.1)',
    backgroundColor: 'rgba(16,185,129,0.05)',
    padding: 10,
    gap: 8,
  },
  foundText: { color: theme.emerald300, fontSize: 11 }, // web text-emerald-300
  foundName: { color: theme.foreground, fontWeight: '700' },
  // web :253 — rounded-lg bg-card border-border p-2
  codeBox: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.card,
    padding: 10,
    gap: 8,
  },
  codeStep: { color: theme.gold, fontSize: 11, fontWeight: '600' }, // web text-gold font-semibold
  codeStep2: { color: theme.slate400, fontSize: 11 },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // web :256 — text-sm font-mono font-bold text-white bg-slate-950 border-slate-700 rounded-lg
  codeText: {
    flex: 1,
    color: theme.foreground,
    fontSize: 14,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.slate700,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  // web :262 — bg-slate-800 text-slate-300 rounded-lg px-2 py-1.5 text-[11px] font-bold
  copyBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyBtnText: { color: theme.slate300, fontSize: 11, fontWeight: '700' },
  confirmBtn: {
    minHeight: 44,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  confirmDisabled: { opacity: 0.6 },
  confirmText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  socialWarn: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.15)',
    backgroundColor: 'rgba(245,158,11,0.06)',
    padding: 8,
  },
  socialWarnText: { color: theme.slate400, fontSize: 11, lineHeight: 16 },
  socialWarnStrong: { color: theme.amber400, fontWeight: '700' },
  cooldownBanner: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.15)',
    backgroundColor: 'rgba(122,95,58,0.2)',
    padding: 10,
  },
  cooldownBannerText: { color: theme.slate400, fontSize: 11, lineHeight: 16 },
  cooldownBannerTitle: { color: theme.goldBright, fontWeight: '700' },
  cooldownAmber: { color: theme.amber400, fontWeight: '700' },
  error: { color: theme.red400, fontSize: 10 },
  footerRow: { flexDirection: 'row', gap: 10, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 12 },
  pickerModal: { flex: 1, backgroundColor: theme.background, padding: 20, gap: 12 },
  countryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  countryFlag: { fontSize: 22 },
  countryName: { color: theme.foreground, fontSize: 15 },
  pressed: { opacity: 0.85 },
  });
}

export default IdentityEditor;
