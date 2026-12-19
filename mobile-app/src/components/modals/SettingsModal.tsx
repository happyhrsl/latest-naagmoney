// ============================================================================
// SettingsModal.tsx — web settings-section.tsx cards (full-screen slide sheet)
// ============================================================================
// Card structure mirrors venom-arena-client settings-section.tsx:
//   Help & Support · Appearance (Theme Mode dark|light) · Audio · Mobile ·
//   Touch Controls · Display · Legal & Data · About · (Account: Log out).
// Bound to '@/lib/settings' (getSettings/updateSettings/subscribeSettings) —
// the modal mirrors the settings store and writes through it. Theme Mode
// drives the native design system via ui.tsx's setThemeMode (the same store
// key the web writes with patch({ theme })).
// Orientation is ONLY persisted here: '@/lib/orientation' applies
// expo-screen-orientation on settings change elsewhere.

import React, { useEffect, useRef, useState } from 'react';
import { View, Modal, ScrollView, Pressable, Switch, StyleSheet, Linking, Platform } from 'react-native';
import { Text } from '@/components/AppText';
import * as Clipboard from 'expo-clipboard';
import { getSettings, updateSettings, subscribeSettings, type GameSettings, type ControlScheme } from '@/lib/settings';
import { apiFetch } from '@/lib/api';
import { storage } from '@/lib/storage';
import { theme, setThemeMode, getThemeMode, useThemeVersion, useStyles, MicroLabel, GhostButton, Row, toast } from '@/components/ui';
import { APP_VERSION, SUPPORT_EMAIL, APP_URL } from '@/config/env';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import {
  BugIcon,
  SunIcon,
  MoonIcon,
  Volume2Icon,
  SmartphoneIcon,
  Gamepad2Icon,
  RotateCwIcon,
  ShieldCheckIcon,
  InfoIcon,
  Trash2Icon,
  MailIcon,
  ShieldIcon,
  RefreshCwIcon,
  GaugeIcon,
  MusicIcon,
  HistoryIcon,
} from '@/lib/icons';
import { showPrivacyOptionsForm } from '@/lib/ads';

interface SettingsModalProps {
  visible: boolean;
  onClose: () => void;
  /** Legacy escape hatch — the web settings dialog has NO log-out row
   *  (ST4 parity), so native removed it too; kept optional so the shell
   *  call site stays source-compatible. */
  onLogout?: () => void;
}

// Control-scheme cloud sync (web settings-section.tsx parity). Web marks an
// explicit local choice with this localStorage key; we use the same key via
// the storage shim so the semantics (and future web/native interop) match.
const CONTROL_SCHEME_CHOSEN_KEY = 'va.controlScheme.chosen';

// Web parity (settings-section.tsx reportIssueHref): exact subject/body
// template. Native has no navigator.userAgent — Platform.OS + Version is the
// closest platform descriptor for the support email body.
function reportIssueHref(): string {
  const platform = `${Platform.OS} ${String(Platform.Version)}`;
  const subject = encodeURIComponent('NaagMoney — Issue Report');
  const body = encodeURIComponent(
    `Describe the issue:\n\n\n---\nApp: NaagMoney ${APP_VERSION}\nPlatform: ${platform}\nTime: ${new Date().toISOString()}\n`,
  );
  return `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
}

// ─── Web card shells ─────────────────────────────────────────────────────────

function SettingsCard({
  icon,
  iconColor,
  title,
  children,
}: {
  icon: (p: { size?: number; color?: string }) => React.JSX.Element;
  iconColor: string;
  title: string;
  children: React.ReactNode;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <View style={[styles.iconTile, { backgroundColor: hexAlpha(iconColor, 0.1), borderColor: hexAlpha(iconColor, 0.2) }]}>
          {icon({ size: 12, color: iconColor })}
        </View>
        <Text style={styles.cardTitle}>{title}</Text>
      </View>
      <View style={styles.cardBody}>{children}</View>
    </View>
  );
}

function ToggleRow({
  label,
  hint,
  value,
  onToggle,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onToggle: (v: boolean) => void;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, { color: theme.slate300 }]}>{label}</Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={(v) => {
          haptic('tickOn');
          onToggle(v);
        }}
        trackColor={{ false: theme.border, true: theme.primary }}
        thumbColor={theme.foreground}
        ios_backgroundColor={theme.border}
      />
    </View>
  );
}

// ── Purchase History (web settings-section.tsx PurchaseHistoryCard parity) ──
// Ad-free passes + skins the player bought. GET /api/player/purchases.
interface PurchaseItem {
  kind: 'pass' | 'skin';
  id: string;
  createdAt: string;
  store?: string;
  durationDays?: number;
  priceUsd?: number;
  itemId?: string;
  itemType?: string;
  amountChips?: number;
}
function prettyItemName(id: string): string {
  return id
    .replace(/^(nsx-|ns-|skin-)/, '')
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
function PurchaseHistoryCard() {
  const styles = useStyles(makeStyles);
  const [items, setItems] = useState<PurchaseItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await apiFetch('/api/player/purchases', { method: 'GET' });
        if (!res.ok) {
          if (alive) setErr(res.status === 401 ? 'Sign in to see your purchases.' : 'Could not load purchases.');
          return;
        }
        const data = (await res.json()) as { purchases?: PurchaseItem[] };
        if (alive) setItems(Array.isArray(data.purchases) ? data.purchases : []);
      } catch {
        if (alive) setErr('Could not load purchases.');
      }
    })();
    return () => { alive = false; };
  }, []);
  return (
    <SettingsCard icon={HistoryIcon} iconColor="#34D399" title="Purchase History">
      {err ? (
        <Text style={styles.rowHint}>{err}</Text>
      ) : items === null ? (
        <Text style={styles.rowHint}>Loading…</Text>
      ) : items.length === 0 ? (
        <Text style={styles.rowHint}>No purchases yet. Ad-free passes and skins you buy will appear here.</Text>
      ) : (
        <View style={{ gap: 6 }}>
          {items.map((it) => {
            const date = new Date(it.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
            const isPass = it.kind === 'pass';
            const title = isPass
              ? `🛡️ Ad-Free Pass — ${it.durationDays} day${it.durationDays === 1 ? '' : 's'}`
              : it.itemType === 'chip_pack'
                ? '🎰 Chip Pack'
                : it.itemType === 'elite-pass'
                  ? '👑 Elite Season Pass'
                  : `🐍 ${prettyItemName(it.itemId || '')}`;
            const amount = isPass
              ? `$${(it.priceUsd ?? 0).toFixed(2)}`
              : `${Math.abs(it.amountChips ?? 0).toLocaleString()} chips`;
            return (
              <View key={it.id} style={styles.purchaseRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.purchaseTitle} numberOfLines={1}>{title}</Text>
                  <Text style={styles.purchaseDate}>{date}{isPass && it.store ? ` · ${it.store}` : ''}</Text>
                </View>
                <Text style={[styles.purchaseAmount, { color: isPass ? '#34D399' : theme.amber400 }]}>{amount}</Text>
              </View>
            );
          })}
        </View>
      )}
    </SettingsCard>
  );
}

function Segmented<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={{ gap: 8 }}>
      {label ? (
        <View>
          <Text style={[styles.rowLabel, { color: theme.slate300 }]}>{label}</Text>
          {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
        </View>
      ) : null}
      <View style={styles.segRow}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <Pressable
              key={o.value}
              style={[styles.segBtn, active && styles.segBtnActive]}
              onPress={() => {
                if (!active) {
                  haptic('tickOn');
                  playSfx('click');
                  onChange(o.value);
                }
              }}
            >
              <Text style={[styles.segText, active && styles.segTextActive]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function OpenChip({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        styles.openChip,
        { borderColor: hexAlpha(color, 0.3), backgroundColor: hexAlpha(color, 0.1) },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={[styles.openChipText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** #RRGGBB → rgba(r,g,b,a) for the web's /10-/20 tint utilities. */
function hexAlpha(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

// ─── Modal ───────────────────────────────────────────────────────────────────

export function SettingsModal({ visible, onClose }: SettingsModalProps) {
  const styles = useStyles(makeStyles); // theme-reactive stylesheet (rebuilt on light/dark flips)
  const [settings, setSettings] = useState<GameSettings>(() => getSettings());
  // Re-render on theme switches (the Appearance toggle mutates ui tokens).
  useThemeVersion();
  // Copy-support-email feedback (web shows 'Copied ✓' for 2s on its copy row).
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Mirror the device settings store; writes elsewhere stay in sync too.
  useEffect(() => {
    setSettings(getSettings());
    const unsub = subscribeSettings((s) => setSettings(s));
    // Cloud-sync (server → device): pull the user's cloud-backed control
    // scheme ONCE on first mount, but ONLY when the local value is still the
    // default ('classic' AND the 'va.controlScheme.chosen' marker is absent)
    // — same rules as web settings-section.tsx. Local wins post-choice.
    try {
      const chosenLocally = storage.getItem(CONTROL_SCHEME_CHOSEN_KEY) === '1';
      if (!chosenLocally && getSettings().controlScheme === 'classic') {
        void apiFetch('/api/player/control-scheme')
          .then(async (res) => {
            if (!res.ok) return;
            const data = (await res.json().catch(() => null)) as { controlScheme?: string | null } | null;
            if (data?.controlScheme === 'joystick') {
              // Server has a non-default preference the local doesn't know
              // about → pull it (null/'classic' on the column = "never set").
              updateSettings({ controlScheme: 'joystick' });
            }
          })
          .catch(() => {
            /* best-effort */
          });
      }
    } catch {
      /* best-effort */
    }
    return () => {
      unsub();
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    };
  }, []);

  const set = (patch: Partial<GameSettings>) => {
    updateSettings(patch);
    // ui.tsx also subscribes to the settings store; patch({ theme }) reaches
    // setThemeMode there. Keeping the explicit call here guarantees the switch
    // even if that subscription is removed later.
    if (patch.theme && patch.theme !== getThemeMode()) setThemeMode(patch.theme);
  };

  // Cloud-sync (device → server): fire-and-forget POST when the user picks a
  // scheme so the choice survives device switches (web handleControlScheme
  // parity). The device store stays the runtime source of truth; failures
  // are silent. The local "chosen" marker stops the mount pull from ever
  // overwriting an explicit choice on a later open.
  const setControlScheme = (scheme: ControlScheme) => {
    set({ controlScheme: scheme });
    try {
      storage.setItem(CONTROL_SCHEME_CHOSEN_KEY, '1');
    } catch {
      /* best-effort */
    }
    void apiFetch('/api/player/control-scheme', {
      method: 'POST',
      body: JSON.stringify({ scheme }),
    }).catch(() => {
      /* best-effort */
    });
  };

  const openLegal = (path: string) => {
    playSfx('click');
    void Linking.openURL(`${APP_URL}${path}`).catch(() => undefined);
  };

  // "Report an issue" — mailto via the OS mail client (web parity).
  const openReportIssue = () => {
    playSfx('click');
    void Linking.openURL(reportIssueHref()).catch(() => undefined);
  };

  // Copy the support email (web copy button with the 2s 'Copied ✓' feedback).
  const copySupportEmail = () => {
    haptic('tickOn');
    void Clipboard.setStringAsync(SUPPORT_EMAIL)
      .then(() => {
        setCopied(true);
        if (copiedTimer.current) clearTimeout(copiedTimer.current);
        copiedTimer.current = setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => undefined);
  };

  const isLight = settings.theme === 'light';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close settings" />
        <View style={[styles.sheet, { backgroundColor: theme.cardAlt, borderColor: theme.border }]}>
          {/* Web DialogContent: bg-slate-950 border-slate-800 */}
          <View style={styles.grabber} />
          <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            {/* Header — web settings-modal.tsx :36-49: 40×40 info tile +
                SETTINGS title + "saved on this device" subtitle (ST1) */}
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <View style={[styles.headerIconTile, { backgroundColor: 'rgba(100,116,139,0.1)', borderColor: 'rgba(100,116,139,0.2)' }]}>
                  <InfoIcon size={20} color={theme.slate400} />
                </View>
                <View style={{ flexShrink: 1 }}>
                  <Text style={[styles.title, { color: theme.foreground }]}>SETTINGS</Text>
                  <Text style={styles.headerSubtitle}>Audio, mobile options, support & legal — saved on this device</Text>
                </View>
              </View>
              {/* Close chip on bg-slate-800 (correction #5: close buttons bg-slate-800) */}
              <GhostButton label="Close" onPress={onClose} style={[styles.closeBtn, { backgroundColor: theme.secondary }]} />
            </View>

            {/* ── Help & Support (web settings-section.tsx:228-249) ── */}
            <SettingsCard icon={BugIcon} iconColor="#FB7185" title="Help & Support">
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowLabel, { color: theme.slate300 }]}>Report an issue</Text>
                  <Text style={styles.rowHint}>Email us for any issue — we reply personally.</Text>
                </View>
                <OpenChip label="✉ Email Us" color="#FB7185" onPress={openReportIssue} />
              </View>
              <Pressable
                onPress={copySupportEmail}
                style={styles.copyRow}
                accessibilityLabel="Support email — tap to copy"
              >
                <Text style={[styles.copyEmail, { color: theme.mutedForeground }]} numberOfLines={1}>
                  {SUPPORT_EMAIL}
                </Text>
                <Text style={styles.copyAction}>{copied ? 'Copied ✓' : 'Copy'}</Text>
              </Pressable>
            </SettingsCard>

            {/* ── Appearance / Theme Mode (web settings-section.tsx:252-293) ── */}
            <SettingsCard icon={isLight ? SunIcon : MoonIcon} iconColor={isLight ? '#F5A33E' : theme.amber400} title="Appearance">
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowLabel, { color: theme.slate300 }]}>Theme Mode</Text>
                  <Text style={styles.rowHint}>Switch between dark and light interface</Text>
                </View>
                <View style={styles.themeSeg}>
                  <Pressable
                    onPress={() => {
                      if (isLight) set({ theme: 'dark' });
                    }}
                    style={[styles.themeSegBtn, !isLight && styles.themeSegBtnDarkActive]}
                    accessibilityRole="button"
                    accessibilityLabel="Dark theme"
                  >
                    <MoonIcon size={14} color={!isLight ? theme.amber300 : theme.mutedForeground} />
                    <Text style={[styles.themeSegText, { color: !isLight ? theme.amber300 : theme.mutedForeground }, !isLight && { fontWeight: '700' }]}>
                      Dark
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      if (!isLight) set({ theme: 'light' });
                    }}
                    style={[styles.themeSegBtn, isLight && styles.themeSegBtnLightActive]}
                    accessibilityRole="button"
                    accessibilityLabel="Light theme"
                  >
                    <SunIcon size={14} color={isLight ? '#B45309' : theme.mutedForeground} />
                    <Text style={[styles.themeSegText, { color: isLight ? '#B45309' : theme.mutedForeground }, isLight && { fontWeight: '700' }]}>
                      Light
                    </Text>
                  </Pressable>
                </View>
              </View>
              {/* Direction arrow — web settings-section.tsx:281-290 (Appearance
                  card, right under Theme Mode). Toast copy verbatim. */}
              <ToggleRow
                label="Direction arrow"
                hint="Show an arrow in front of your snake pointing where you are steering"
                value={settings.directionArrow}
                onToggle={(v) => {
                  set({ directionArrow: v });
                  toast(v ? 'Direction arrow on' : 'Direction arrow off');
                }}
              />
            </SettingsCard>

            {/* ── Audio (web Audio card) ── */}
            <SettingsCard icon={Volume2Icon} iconColor="#34D399" title="Audio">
              <ToggleRow
                label="Music"
                hint="Arena theme track"
                value={settings.music}
                onToggle={(v) => set({ music: v })}
              />
              <ToggleRow
                label="Sound effects"
                hint="Clicks, chip pickup, cash-out, elimination"
                value={settings.sound}
                onToggle={(v) => set({ sound: v })}
              />
            </SettingsCard>

            {/* ── Mobile (web Mobile card — isTouch surfaces only) ── */}
            <SettingsCard icon={SmartphoneIcon} iconColor="#64748B" title="Mobile">
              <ToggleRow
                label="Performance mode"
                hint="Renders at lower resolution — smoother on low-end phones, saves battery"
                value={settings.perfMode}
                onToggle={(v) => set({ perfMode: v })}
              />
              <ToggleRow
                label="Vibration"
                hint="Haptic feedback on death and cash-out"
                value={settings.haptics}
                onToggle={(v) => set({ haptics: v })}
              />
            </SettingsCard>

            {/* ── Touch Controls (web Controls card — classic | joystick) ── */}
            <SettingsCard icon={Gamepad2Icon} iconColor="#34D399" title="Touch Controls">
              <Text style={styles.bodyText}>
                Choose how you steer on touch devices. Desktop keyboard + mouse work in all schemes.
              </Text>
              <View style={styles.schemeGrid}>
                {([
                  { id: 'classic' as const, label: 'Classic', hint: 'Drag to steer' },
                  { id: 'joystick' as const, label: 'Joystick', hint: 'Virtual stick' },
                ]).map((opt) => {
                  const active = settings.controlScheme === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      onPress={() => setControlScheme(opt.id)}
                      style={[styles.schemeBtn, active ? styles.schemeBtnActive : { borderColor: theme.border }]}
                      accessibilityRole="button"
                      accessibilityLabel={opt.label}
                    >
                      <Text style={[styles.schemeLabel, { color: active ? theme.emerald300 : theme.mutedForeground }]}>{opt.label}</Text>
                      <Text style={[styles.schemeHint, { color: theme.mutedForeground }]}>{opt.hint}</Text>
                    </Pressable>
                  );
                })}
              </View>
              <Text style={styles.bodyTextSmall}>
                {settings.controlScheme === 'classic'
                  ? 'Drag anywhere on the canvas to steer. Boost = the Boost button, double-tap-and-hold, or a second finger anywhere.'
                  : 'A fixed virtual joystick steers; Boost = the Boost button or a second finger anywhere. Two-finger boost excludes action buttons.'}
              </Text>
              {settings.controlScheme === 'joystick' && (
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowLabel, { color: theme.slate300 }]}>Joystick side</Text>
                    <Text style={styles.rowHint}>Left = right-handed (left thumb steers); Right = left-handed</Text>
                  </View>
                  <Segmented
                    label=""
                    value={settings.joystickSide}
                    options={[
                      { value: 'left', label: 'Left' },
                      { value: 'right', label: 'Right' },
                    ]}
                    onChange={(v) => set({ joystickSide: v })}
                  />
                </View>
              )}
            </SettingsCard>

            {/* ── Display (web Display card) ── */}
            <SettingsCard icon={RotateCwIcon} iconColor="#2DD4BF" title="Display">
              <ToggleRow
                label="Landscape in matches"
                hint="Auto-rotates to landscape when you enter an arena; restores your normal orientation on exit"
                value={settings.landscapeInMatch}
                onToggle={(v) => set({ landscapeInMatch: v })}
              />
            </SettingsCard>

            {/* ── Legal & Data (web Legal & Data card :403-454 — Privacy Policy
                + Delete account + data-requests line ONLY; the native-only
                Terms/Fair-Play/Refunds/Contact rows were removed for web
                parity, ST3) ── */}
            <PurchaseHistoryCard />

            <SettingsCard icon={ShieldCheckIcon} iconColor="#FBBF24" title="Legal & Data">
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowLabel, { color: theme.slate300 }]}>Privacy Policy</Text>
                  <Text style={styles.rowHint}>What we collect and how it is protected</Text>
                </View>
                <OpenChip label="Open" color="#FBBF24" onPress={() => openLegal('/privacy')} />
              </View>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowLabel, { color: theme.slate300 }]}>Delete account & data</Text>
                  <Text style={styles.rowHint}>Self-service in Profile → Delete Account, or email us</Text>
                </View>
                <Trash2Icon size={14} color={theme.mutedForeground} />
              </View>
              {/* Ad consent preferences (web settings-section.tsx:435-454 — the
                  UMP revise entry point required by Google's EEA consent
                  policy; native-only row) */}
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowLabel, { color: theme.slate300 }]}>Ad consent preferences</Text>
                  <Text style={styles.rowHint}>Revisit your Google ad-consent choices (personalization, vendors)</Text>
                </View>
                <Pressable
                  onPress={async () => {
                    playSfx('click');
                    const ok = await showPrivacyOptionsForm();
                    if (!ok) toast('Ad consent form unavailable in preview mode.');
                  }}
                  style={({ pressed }) => [styles.privacyBtn, pressed && { opacity: 0.8 }]}
                >
                  <ShieldIcon size={12} color={theme.foreground} />
                  <Text style={styles.privacyBtnText}>Privacy Options</Text>
                </Pressable>
              </View>
              <Text style={styles.bodyTextSmall}>
                Data access or removal requests: <Text style={[styles.copyEmailInline, { color: theme.foreground }]}>{SUPPORT_EMAIL}</Text>
              </Text>
            </SettingsCard>

            {/* ── About (web :458-468 — brand tagline + season reset) ── */}
            <SettingsCard icon={InfoIcon} iconColor={theme.primary} title="About">
              <View style={styles.rowBetween}>
                <View style={{ gap: 2 }}>
                  <Text style={[styles.infoVal, { color: theme.foreground }]}>NaagMoney</Text>
                  <Text style={styles.aboutTagline}>Harvest. Hunt. Playoff.</Text>
                  <Text style={styles.aboutSub}>A Global Championship Snake Arena</Text>
                </View>
                <View style={styles.aboutReset}>
                  <RefreshCwIcon size={11} color={theme.mutedForeground} />
                  <Text style={styles.aboutResetText}>Season resets Jan 1</Text>
                </View>
              </View>
              <Row left={<MicroLabel>VERSION</MicroLabel>} right={<Text style={[styles.infoVal, { color: theme.foreground }]}>v{APP_VERSION}</Text>} />
              <Row
                left={<MicroLabel>PLAY ONLINE</MicroLabel>}
                right={
                  <Pressable onPress={() => openLegal('')} hitSlop={6}>
                    <Text style={[styles.legalLink, { color: theme.primary }]}>naagmoney.com</Text>
                  </Pressable>
                }
              />
              <Text style={styles.aboutSub}>
                © {new Date().getFullYear()} NaagMoney™. All rights reserved.
              </Text>
              <Text style={styles.aboutSub}>
                Chips are a virtual play currency with no real-money value.
              </Text>
            </SettingsCard>

            {/* Roadmap chips (web :472-480) + autoplay footnote (:482-485) */}
            <View style={styles.roadmapRow}>
              <GaugeIcon size={13} color={theme.mutedForeground} />
              <Text style={styles.roadmapLabel}>Coming soon:</Text>
              {['Push notifications', 'More languages', 'Cloud settings sync'].map((x) => (
                <View key={x} style={styles.roadmapChip}>
                  <Text style={styles.roadmapChipText}>{x}</Text>
                </View>
              ))}
            </View>
            <View style={styles.autoplayFootnote}>
              <MusicIcon size={11} color={theme.mutedForeground} />
              <Text style={styles.autoplayText}>
                Audio engine starts after your first tap (browser autoplay rules).
              </Text>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// Theme-reactive stylesheet: module-scope StyleSheet.create bakes import-time
// (dark) token values forever — makeStyles + useStyles rebuilds on theme flip.
function makeStyles() {
  return StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.78)' },
  sheet: {
    flex: 1,
    marginTop: 48,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  grabber: {
    alignSelf: 'center',
    width: 44,
    height: 4,
    borderRadius: 2,
    backgroundColor: theme.border,
    marginTop: 10,
    marginBottom: 2,
  },
  content: { padding: 16, paddingBottom: 48, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  // ST1 (web settings-modal.tsx :37-48): tile + title stack
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  headerIconTile: {
    width: 40,
    height: 40,
    borderRadius: 12, // rounded-xl
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSubtitle: { color: theme.slate400, fontSize: 12, marginTop: 2 }, // text-xs text-slate-400
  title: { fontSize: 16, fontWeight: '900', letterSpacing: 1 }, // text-base font-black
  closeBtn: { paddingVertical: 8, paddingHorizontal: 14 },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.card, // web Card: bg-slate-900/30 (lighter than the slate-950 sheet)
    padding: 12,
    gap: 10,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconTile: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: { color: theme.slate300, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
  cardBody: { gap: 10 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 },
  rowLabel: { fontWeight: '600', fontSize: 12 }, // text-xs font-semibold text-slate-300
  rowHint: { color: theme.info, fontSize: 11, marginTop: 2 }, // text-[11px] text-slate-500
  purchaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(29,41,61,0.6)',
    backgroundColor: 'rgba(2,6,23,0.5)',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  purchaseTitle: { color: theme.slate300, fontSize: 11, fontWeight: '600' },
  purchaseDate: { color: theme.slate500, fontSize: 10, marginTop: 1 },
  purchaseAmount: { fontSize: 11, fontWeight: '700', flexShrink: 0 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  segRow: {
    flexDirection: 'row',
    backgroundColor: theme.background,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 3,
    gap: 3,
  },
  segBtn: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 8, minWidth: 70 },
  segBtnActive: { backgroundColor: theme.primary },
  segText: { color: theme.mutedForeground, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  segTextActive: { color: theme.primaryForeground },
  // ST5 (web bg-slate-950/60 → light #fef8ee): theme.cardAlt flips for light
  themeSeg: {
    flexDirection: 'row',
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    padding: 4,
    gap: 4,
  },
  themeSegBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 7,
    minHeight: 36,
  },
  themeSegBtnDarkActive: {
    backgroundColor: 'rgba(245,158,11,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.3)',
  },
  themeSegBtnLightActive: {
    backgroundColor: 'rgba(245,163,62,0.2)',
    borderWidth: 1,
    borderColor: 'rgba(245,163,62,0.5)',
  },
  themeSegText: { fontSize: 12, fontWeight: '600' },
  // Touch Controls scheme grid
  schemeGrid: { flexDirection: 'row', gap: 8 },
  schemeBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 2,
    minHeight: 56,
    justifyContent: 'center',
  },
  schemeBtnActive: { backgroundColor: 'rgba(52,211,153,0.15)', borderColor: 'rgba(52,211,153,0.4)' },
  schemeLabel: { fontSize: 11, fontWeight: '700' },
  schemeHint: { fontSize: 9 },
  bodyText: { color: theme.info, fontSize: 11, lineHeight: 15 },
  bodyTextSmall: { color: theme.slate600, fontSize: 10, lineHeight: 14 },
  // ST8 (web :244 rounded-lg bg-slate-950/50 border-slate-800/60)
  copyRow: {
    borderWidth: 1,
    borderRadius: 8,
    backgroundColor: theme.cardAlt,
    borderColor: theme.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 40,
  },
  copyEmail: { fontSize: 11, flex: 1 },
  copyEmailInline: { fontSize: 11, fontWeight: '700' },
  copyAction: { color: theme.mutedForeground, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  openChip: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    minHeight: 36,
    justifyContent: 'center',
  },
  openChipText: { fontSize: 11, fontWeight: '700' },
  infoVal: { fontWeight: '700', fontSize: 12 },
  legalLink: { fontWeight: '700', fontSize: 12, textDecorationLine: 'underline' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  // ST6 (web bg-slate-900/60 border-slate-700/60 → theme.slate900/slate700;
  // light #ffffff / #fde68a)
  privacyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: theme.slate900,
    borderWidth: 1,
    borderColor: theme.slate700,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  privacyBtnText: { color: theme.foreground, fontSize: 11, fontWeight: '700' },
  aboutTagline: { color: theme.foreground, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  aboutSub: { color: theme.mutedForeground, fontSize: 10 },
  aboutReset: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  aboutResetText: { color: theme.mutedForeground, fontSize: 10, fontFamily: 'monospace' },
  // ST7 (web :472-480): row surface is white in light, slate-900/10 in dark;
  // chips bg-slate-950/40 → theme.cardAlt
  roadmapRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    backgroundColor: getThemeMode() === 'light' ? '#FFFFFF' : 'rgba(15,23,42,0.1)',
    padding: 10,
  },
  roadmapLabel: { color: theme.mutedForeground, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  roadmapChip: {
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  roadmapChipText: { color: theme.mutedForeground, fontSize: 10, fontWeight: '700' },
  autoplayFootnote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingBottom: 4,
  },
  autoplayText: { color: theme.mutedForeground, fontSize: 10 },
  });
}

export default SettingsModal;
