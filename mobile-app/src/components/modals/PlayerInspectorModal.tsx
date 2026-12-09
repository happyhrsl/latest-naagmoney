// ============================================================================
// PlayerInspectorModal.tsx — admin PLAYER DOSSIER inspector
// ============================================================================
// 1:1 native port of the web's player-inspector-modal.tsx (the 615-line
// dossier: identity row, rank pills, social counts, timeline, career stats,
// loadout, milestone chips, social links, Hall of Fame, and the Follow /
// Rival / Friend / Block action bar) MERGED with the admin surfaces that the
// web Admin PLAYERS tab opens from the same player row (admin/players/
// player-detail.tsx + admin/players/pass-tickets.tsx + players-tab.tsx
// handlers): role/banned badges, full stats grid, daily streak & gifts, clan,
// social links, equipped cosmetics, referral support, email verification,
// Pass & Tickets admin tools, chip add/remove and ban/unban.
// Every endpoint, method, body, success/error string and refresh behavior
// matches the web call sites verbatim.
//
// Theme mapping: slate-950/900 → theme.background/card, emerald →
// theme.success (the theme's green token, as used by ChipBadge 'green'),
// amber/yellow → theme.warning/goldBright, red/rose → theme.danger,
// bronze → theme.bronze, info → theme.info.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Modal,
  Pressable,
  ScrollView,
  Image,
  Linking,
  TextInput,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson, ApiError } from '@/lib/api';
import { monoFamily } from '@/lib/fonts';
import {
  theme,
  useStyles,
  getThemeMode,
  Panel,
  MicroLabel,
  GoldButton,
  GhostButton,
  SectionTitle,
  Loading,
  EmptyState,
  Row,
  Stat,
} from '@/components/ui';
import { SparklesIcon, CrownIcon } from '@/lib/icons';
import { useAuth } from '@/state/AuthProvider';
import { fmtChipsIndian, formatChipsShort } from '@/lib/format-chips';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import {
  countryFlag,
  milestoneTierForChips,
  getCosmeticById,
  MILESTONE_TIERS,
} from '@/lib/game-config';

// ─── Props ───────────────────────────────────────────────────────────────────

interface PlayerInspectorModalProps {
  visible: boolean;
  /** userTag of the player to inspect (null → modal stays closed). */
  userTag: string | null;
  onClose: () => void;
  /** Fired after a successful moderation action so the parent list refreshes. */
  onChanged?: () => void;
}

// ─── API payload shapes (defensive — the server owns these) ──────────────────

interface AdminPlayerDetail {
  userTag?: string;
  name?: string;
  country?: string;
  avatar?: string | null;
  role?: string;
  banned?: boolean;
  bankedChips?: number;
  level?: number;
  clanTag?: string | null;
  clanRank?: string | null;
  lastSeenAt?: string | null;
  createdAt?: string | null;
  email?: string | null;
  emailVerified?: boolean;
  totalEarned?: number;
  totalLost?: number;
  lifetimeKills?: number;
  lifetimeDeaths?: number;
  lifetimeExtracts?: number;
  bestStreak?: number;
  biggestExtract?: number;
  dailyStreak?: number;
  streakFreezes?: number;
  referralCode?: string | null;
  unlockedSkins?: string | null;
  currentSkin?: string | null;
  currentTrail?: string | null;
  currentDeath?: string | null;
  instagram?: string | null;
  youtube?: string | null;
  twitch?: string | null;
  matchCount?: number;
  giftsSent?: number;
  giftsReceived?: number;
  friendsCount?: number;
  clipCount?: number;
  clanMembers?: { clanName?: string; memberCount?: number } | null;
  referredBy?: {
    status?: string;
    matchesPlayed?: number;
    reward?: number;
    referrer?: { userTag?: string; name?: string };
  } | null;
  referredPlayers?: Array<{
    status?: string;
    matchesPlayed?: number;
    reward?: number;
    referred?: { userTag?: string; name?: string };
  }> | null;
  [key: string]: unknown;
}

interface PublicProfile {
  avatar?: string | null;
  bankedChips?: number;
  level?: number;
  friendsCount?: number;
  followersCount?: number;
  followingCount?: number;
  rivalsCount?: number;
  milestones?: Array<{ id?: string; tierId?: string; chipsAtMilestone?: number; createdAt?: string }>;
  hofEntries?: Array<{
    id?: string;
    inductionType?: string;
    hofBadge?: string | null;
    title?: string | null;
    championshipYear?: number | null;
    championshipRank?: number | null;
    chipsAtInduction?: number;
    inductedAt?: string;
  }>;
  instagram?: string | null;
  youtube?: string | null;
  twitch?: string | null;
  lifetimeKills?: number | null;
  lifetimeDeaths?: number | null;
  lifetimeExtracts?: number | null;
  bestStreak?: number | null;
  biggestExtract?: number | null;
  totalEarned?: number | null;
  totalLost?: number | null;
  currentSkin?: string | null;
  currentTrail?: string | null;
  currentDeath?: string | null;
  currentFlag?: string | null;
  currentBanner?: string | null;
  clanTag?: string | null;
  clanRank?: string | null;
  createdAt?: string | null;
  lastSeenAt?: string | null;
  [key: string]: unknown;
}

interface FriendRow {
  userTag?: string;
  [key: string]: unknown;
}

interface FriendsList {
  friends?: FriendRow[];
  pendingSent?: FriendRow[];
  blocked?: FriendRow[];
  [key: string]: unknown;
}

interface PassState {
  userTag?: string;
  adFreeUntil?: string | null;
  adUnlockUntil?: string | null;
  tickets?: number;
  passActive?: boolean;
  windowActive?: boolean;
}

interface PassOrderRow {
  id?: string;
  createdAt?: string;
  sku?: string;
  durationDays?: number;
  store?: string;
  ticketsGranted?: number;
}

interface PassLedgerRow {
  id?: string;
  createdAt?: string;
  delta?: number;
  reason?: string;
}

interface PassView {
  player?: PassState;
  orders?: PassOrderRow[];
  ledger?: PassLedgerRow[];
  [key: string]: unknown;
}

interface PlanRow {
  sku: string;
  label: string;
  days: number;
  tickets: number;
}

type ToastTone = 'success' | 'error' | 'info';

interface ToastMsg {
  text: string;
  tone: ToastTone;
}

// ─── Defensive helpers ───────────────────────────────────────────────────────

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = '—'): string {
  if (typeof v === 'string' && v.length > 0) return v;
  if (typeof v === 'number' && isFinite(v)) return String(v);
  return fallback;
}

/** Dossier "last seen" — exact port of the web inspector's relativeTime(). */
function relativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

/** Admin detail "Seen/Joined" — exact port of web lib/date-utils timeAgo(). */
function timeAgo(date: string): string {
  const then = new Date(date).getTime();
  const diff = Math.max(0, Date.now() - then);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(months / 12);
  return `${years}y ago`;
}

/** Port of web admin/_format-helpers fmtWhen(). */
function fmtWhen(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
}

/** Port of web admin/_format-helpers fmtDaysLeft(). */
function fmtDaysLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'expired';
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  return d > 0 ? `${d}d ${h}h left` : `${h}h left`;
}

/** Dossier "Since" line — new Date(...).toLocaleDateString('en-US', …). */
function memberSinceFmt(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Append an alpha byte to a 6-digit hex color (#RRGGBBAA — RN-native). */
function withAlpha(hex: string, alpha: number): string {
  const h = hex.startsWith('#') ? hex.slice(1, 7) : hex.slice(0, 6);
  return `#${h}${alpha.toString(16).padStart(2, '0')}`;
}

// Championship hofBadge ids → pretty labels (fallback when an entry has no title)
const HOF_BADGE_LABELS: Record<string, string> = {
  crown: '👑 Crown',
  silver: '🥈 Silver',
  bronze: '🥉 Bronze',
  contender: '🛡️ Contender',
};

// ─── Small building blocks ───────────────────────────────────────────────────

function MonoPill({ label, color }: { label: string; color: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View
      style={[
        styles.pill,
        { borderColor: withAlpha(color, 0x40), backgroundColor: withAlpha(color, 0x10) },
      ]}
    >
      <Text style={[styles.pillText, { color }]}>{label}</Text>
    </View>
  );
}

/** Dossier compact stat cell (web `S` component). */
function DossierStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.dossierStat}>
      <Text style={styles.dossierStatLabel}>{label}</Text>
      <Text style={[styles.dossierStatValue, tone ? { color: tone } : null]} numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

type ActionTone = 'success' | 'danger' | 'warning' | 'ghost';

const ACTION_TONES: Record<ActionTone, { bg: string; fg: string; border: string }> = {
  success: { bg: theme.success, fg: '#FFFFFF', border: theme.success },
  danger: { bg: theme.danger, fg: '#FFFFFF', border: theme.danger },
  warning: { bg: theme.warning, fg: '#FFFFFF', border: theme.warning },
  ghost: { bg: theme.cardAlt, fg: theme.foreground, border: theme.border },
};

/** Small tinted/solid action button (min touch height 44). */
function ActionBtn({
  label,
  onPress,
  disabled,
  tone,
  style,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  tone: ActionTone;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles(makeStyles);
  const c = ACTION_TONES[tone];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.actionBtn,
        { backgroundColor: c.bg, borderColor: c.border },
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Text style={[styles.actionBtnText, { color: c.fg }]}>{label}</Text>
    </Pressable>
  );
}

type FooterVariant =
  | 'solidDanger'
  | 'tintDanger'
  | 'solidWarning'
  | 'tintWarning'
  | 'solidSuccess'
  | 'tintSuccess'
  | 'faintDanger'
  | 'faintSuccess';

const FOOTER_VARIANTS: Record<FooterVariant, { bg: string; fg: string; border: string }> = {
  solidDanger: { bg: theme.danger, fg: '#FFFFFF', border: theme.danger },
  tintDanger: { bg: withAlpha(theme.danger, 0x26), fg: theme.danger, border: withAlpha(theme.danger, 0x66) },
  solidWarning: { bg: theme.warning, fg: '#FFFFFF', border: theme.warning },
  tintWarning: { bg: withAlpha(theme.warning, 0x26), fg: theme.warning, border: withAlpha(theme.warning, 0x66) },
  solidSuccess: { bg: theme.success, fg: '#FFFFFF', border: theme.success },
  tintSuccess: { bg: withAlpha(theme.success, 0x26), fg: theme.success, border: withAlpha(theme.success, 0x66) },
  faintDanger: { bg: withAlpha(theme.danger, 0x14), fg: theme.danger, border: withAlpha(theme.danger, 0x33) },
  faintSuccess: { bg: withAlpha(theme.success, 0x1a), fg: theme.success, border: withAlpha(theme.success, 0x4d) },
};

/** Dossier footer social action (Follow / Rival / Friend / Block). */
function FooterBtn({
  label,
  onPress,
  disabled,
  variant,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  variant: FooterVariant;
}) {
  const styles = useStyles(makeStyles);
  const c = FOOTER_VARIANTS[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.footerBtn,
        { backgroundColor: c.bg, borderColor: c.border },
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.footerBtnText, { color: c.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Admin social link row (opens the stored URL). */
function AdminLink({ label, url, color }: { label: string; url: string; color: string }) {
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      onPress={() => {
        haptic('tickOn');
        void Linking.openURL(url).catch(() => {});
      }}
      style={({ pressed }) => [styles.adminLinkRow, pressed && styles.pressed]}
    >
      <Text style={[styles.adminLinkText, { color }]}>↗ {label}</Text>
    </Pressable>
  );
}

// ─── Modal ───────────────────────────────────────────────────────────────────

export function PlayerInspectorModal({ visible, userTag, onClose, onChanged }: PlayerInspectorModalProps) {
  const styles = useStyles(makeStyles); // theme-reactive stylesheet (rebuilt on light/dark flips)
  const { player: me } = useAuth();
  // Admin-only surface — same gate as AdminPanel; never weakened.
  const isAdmin = me?.role === 'admin';

  // Dossier social state (web player-inspector-modal.tsx)
  const [friendRequested, setFriendRequested] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [blockLoading, setBlockLoading] = useState(false);
  const [isFollowing, setIsFollowing] = useState(false);
  const [isRival, setIsRival] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [rivalLoading, setRivalLoading] = useState(false);
  const [rivalToFriendLoading, setRivalToFriendLoading] = useState(false);

  // Data
  const [detail, setDetail] = useState<AdminPlayerDetail | null>(null);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(false);

  // Pass & Tickets (web admin/players/pass-tickets.tsx)
  const [pass, setPass] = useState<PassView | null>(null);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [passBusy, setPassBusy] = useState(false);
  const [sku, setSku] = useState('');
  const [ticketDelta, setTicketDelta] = useState('');
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  // Moderation
  const [chipAmount, setChipAmount] = useState('');
  const [busy, setBusy] = useState(false);

  // Inline toast (replaces the web's notify() — same tones/copy)
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((text: string, tone: ToastTone = 'success') => {
    setToast({ text, tone });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => aliveRef.current && setToast(null), 4000);
  }, []);

  const fetchIdRef = useRef(0);

  // One fetch pass: admin detail + public dossier + pass view + social checks.
  const fetchData = useCallback(async (tag: string, reset: boolean) => {
    const fetchId = ++fetchIdRef.current;
    if (reset) {
      // Reset per-target state (web resets when the inspected player changes)
      setFriendRequested(false);
      setBlocked(false);
      setIsFollowing(false);
      setIsRival(false);
      setRivalToFriendLoading(false);
      setConfirmRevoke(false);
      setToast(null);
      setDetail(null);
      setProfile(null);
      setPass(null);
      setLoading(true);
    }
    const [d, pf, pv, fl, fw, rv] = await Promise.allSettled([
      apiJson<AdminPlayerDetail>(`/api/admin/players/${encodeURIComponent(tag)}`),
      apiJson<PublicProfile>(`/api/player/public-profile?tag=${encodeURIComponent(tag)}`),
      apiJson<PassView>(`/api/admin/economy?view=player&userTag=${encodeURIComponent(tag)}`),
      apiJson<FriendsList>('/api/friends/list'),
      apiJson<{ following?: boolean }>(`/api/player/follow?tag=${encodeURIComponent(tag)}`),
      apiJson<{ isRival?: boolean }>(`/api/rivals?check=${encodeURIComponent(tag)}`),
    ]);
    if (!aliveRef.current || fetchIdRef.current !== fetchId) return;
    if (d.status === 'fulfilled' && isObj(d.value)) setDetail(d.value as AdminPlayerDetail);
    if (pf.status === 'fulfilled' && isObj(pf.value)) setProfile(pf.value as PublicProfile);
    if (pv.status === 'fulfilled' && isObj(pv.value)) setPass(pv.value as PassView);
    if (fl.status === 'fulfilled') {
      const list = fl.value;
      const isBlk = (list.blocked ?? []).some((b) => b.userTag === tag);
      if (isBlk) setBlocked(true);
      // Accepted friend OR already-sent pending request → disabled "SENT" state
      const isFrnd = (list.friends ?? []).some((f) => f.userTag === tag);
      const isPendingSent = (list.pendingSent ?? []).some((f) => f.userTag === tag);
      if (isFrnd || isPendingSent) setFriendRequested(true);
    }
    if (fw.status === 'fulfilled' && fw.value?.following === true) setIsFollowing(true);
    if (rv.status === 'fulfilled' && rv.value?.isRival === true) setIsRival(true);
    if (reset) setLoading(false);
  }, []);

  // Load (or reload) the dossier whenever the sheet opens for a tag.
  useEffect(() => {
    if (!visible || !isAdmin) return;
    const tag = typeof userTag === 'string' ? userTag.trim() : '';
    if (!tag) return;
    void fetchData(tag, true);
  }, [visible, userTag, isAdmin, fetchData]);

  // Pass-plan catalog (GET /api/admin/economy default view → plans[])
  useEffect(() => {
    if (!visible || !isAdmin) return;
    let cancelled = false;
    apiJson<{ plans?: Array<Record<string, unknown>> }>('/api/admin/economy')
      .then((s) => {
        if (cancelled) return;
        const list = Array.isArray(s?.plans)
          ? (s?.plans ?? [])
              .filter(isObj)
              .map((pl) => ({
                sku: str(pl.sku, ''),
                label: str(pl.label, str(pl.sku, '')),
                days: num(pl.days),
                tickets: num(pl.tickets),
              }))
              .filter((pl) => pl.sku.length > 0)
          : [];
        setPlans(list);
        setSku((cur) => cur || list[0]?.sku || '');
      })
      .catch(() => {
        /* transient */
      });
    return () => {
      cancelled = true;
    };
  }, [visible, isAdmin]);

  // Refresh inspector data + parent list after a successful action
  // (web refreshAll(): fetchPlayers + fetchDetail).
  const refreshAll = useCallback(() => {
    const tag = typeof userTag === 'string' ? userTag.trim() : '';
    if (tag) void fetchData(tag, false);
    onChanged?.();
  }, [userTag, fetchData, onChanged]);

  // ── Social handlers (verbatim ports of the web inspector) ─────────────────

  const displayName = str(profile?.name ?? detail?.name, str(userTag, '?'));

  async function handleAddFriend() {
    if (!userTag) return;
    haptic('tickOn');
    if (friendRequested) {
      // Cancel the pending friend request
      try {
        const data = await apiJson<{ ok?: boolean; error?: string }>(
          `/api/friends/request?userTag=${encodeURIComponent(userTag)}`,
          { method: 'DELETE' },
        );
        if (data.ok) {
          setFriendRequested(false);
          showToast('Friend request cancelled.', 'info');
        } else showToast(data.error || 'Failed to cancel request.', 'error');
      } catch {
        showToast('Network error.', 'error');
      }
      return;
    }
    try {
      const data = await apiJson<{ ok?: boolean; error?: string }>('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ userTag }),
      });
      if (data.ok) {
        setFriendRequested(true);
        showToast(`Friend request sent to ${displayName}!`, 'success');
      } else showToast(data.error || 'Failed to send request.', 'error');
    } catch {
      showToast('Network error.', 'error');
    }
  }

  async function handleFollowToggle() {
    if (!userTag) return;
    setFollowLoading(true);
    try {
      const data = await apiJson<{ following?: boolean; followersCount?: number }>('/api/player/follow', {
        method: 'POST',
        body: JSON.stringify({ tag: userTag }),
      });
      if (data.following !== undefined) {
        setIsFollowing(data.following);
        setProfile((prev) => (prev ? { ...prev, followersCount: data.followersCount } : prev));
      }
    } catch {
      /* silent (web parity) */
    } finally {
      if (aliveRef.current) setFollowLoading(false);
    }
  }

  async function handleRivalToggle() {
    if (!userTag) return;
    setRivalLoading(true);
    try {
      const data = await apiJson<{ isRival?: boolean; rivalsCount?: number }>('/api/rivals', {
        method: 'POST',
        body: JSON.stringify({ tag: userTag, name: displayName, action: isRival ? 'remove' : 'add' }),
      });
      if (data.isRival !== undefined) {
        setIsRival(data.isRival);
        setProfile((prev) => (prev ? { ...prev, rivalsCount: data.rivalsCount } : prev));
        showToast(
          data.isRival ? `${displayName} added as rival!` : `${displayName} removed from rivals.`,
          data.isRival ? 'error' : 'success',
        );
      }
    } catch {
      /* silent (web parity) */
    } finally {
      if (aliveRef.current) setRivalLoading(false);
    }
  }

  async function handleRivalToFriend() {
    if (!userTag) return;
    setRivalToFriendLoading(true);
    try {
      const rivalData = await apiJson<{ isRival?: boolean; rivalsCount?: number }>('/api/rivals', {
        method: 'POST',
        body: JSON.stringify({ tag: userTag, name: displayName, action: 'remove' }),
      });
      if (rivalData.isRival === false) {
        setIsRival(false);
        setProfile((prev) => (prev ? { ...prev, rivalsCount: Math.max(0, num(prev.rivalsCount) - 1) } : prev));
      }
      if (!friendRequested) {
        const friendData = await apiJson<{ ok?: boolean; error?: string }>('/api/friends/request', {
          method: 'POST',
          body: JSON.stringify({ userTag }),
        });
        if (friendData.ok) {
          setFriendRequested(true);
          showToast(`${displayName} is now a friend! Rivalry removed.`, 'success');
        } else {
          showToast(`Rivalry removed, but couldn't send friend request: ${friendData.error || 'unknown'}`, 'error');
        }
      } else {
        showToast(`${displayName} is no longer a rival.`, 'success');
      }
    } catch {
      showToast('Network error. Try again.', 'error');
    } finally {
      if (aliveRef.current) setRivalToFriendLoading(false);
    }
  }

  async function handleBlockToggle() {
    if (!userTag) return;
    setBlockLoading(true);
    try {
      if (blocked) {
        const data = await apiJson<{ ok?: boolean; error?: string }>(
          `/api/friends/block?userTag=${encodeURIComponent(userTag)}`,
          { method: 'DELETE' },
        );
        if (data.ok) {
          setBlocked(false);
          showToast(`${displayName} unblocked.`, 'success');
        } else showToast(data.error || 'Failed to unblock.', 'error');
      } else {
        const data = await apiJson<{ ok?: boolean; error?: string }>('/api/friends/block', {
          method: 'POST',
          body: JSON.stringify({ userTag }),
        });
        if (data.ok) {
          setBlocked(true);
          showToast(`${displayName} blocked.`, 'error');
        } else showToast(data.error || 'Failed to block.', 'error');
      }
    } catch {
      showToast('Network error.', 'error');
    } finally {
      if (aliveRef.current) setBlockLoading(false);
    }
  }

  // ── Moderation handlers (verbatim ports of the web players-tab) ───────────

  async function modifyChips(type: 'add' | 'remove') {
    const tag = typeof userTag === 'string' ? userTag.trim() : '';
    if (!tag || !chipAmount.trim()) {
      showToast('Select a player and enter an amount.', 'error');
      return;
    }
    const amount = Math.abs(Number(chipAmount));
    if (!Number.isFinite(amount) || amount === 0) {
      showToast('Amount must be a positive number.', 'error');
      return;
    }
    setBusy(true);
    try {
      await apiJson('/api/admin/modify-chips', {
        method: 'POST',
        body: JSON.stringify({ userTag: tag, amount: type === 'remove' ? -amount : amount }),
      });
      haptic('cash');
      playSfx('cash');
      showToast(
        `${type === 'remove' ? 'Removed' : 'Added'} ${formatChipsShort(amount)} chips for ${tag}.`,
        'success',
      );
      setChipAmount('');
      refreshAll();
    } catch (e) {
      showToast(
        e instanceof ApiError ? e.message || 'Failed to modify chips.' : 'Network error while modifying chips.',
        'error',
      );
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }

  async function banToggle() {
    const tag = typeof userTag === 'string' ? userTag.trim() : '';
    if (!tag || !detail) return;
    const banning = detail.banned !== true;
    setBusy(true);
    try {
      await apiJson('/api/admin/ban', {
        method: 'POST',
        body: JSON.stringify({ userTag: tag, banned: banning }),
      });
      haptic('tickOn');
      playSfx('click');
      showToast(`${str(detail.name, tag)} has been ${banning ? 'banned' : 'unbanned'}.`, banning ? 'info' : 'success');
      refreshAll();
    } catch (e) {
      showToast(
        e instanceof ApiError ? e.message || `Failed to ${banning ? 'ban' : 'unban'} player.` : 'Network error.',
        'error',
      );
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }

  async function verifyEmail() {
    const tag = typeof userTag === 'string' ? userTag.trim() : '';
    if (!tag || !detail) return;
    setBusy(true);
    try {
      await apiJson('/api/admin/verify-email', {
        method: 'POST',
        body: JSON.stringify({ userTag: tag }),
      });
      haptic('tickOn');
      showToast(`Email verified for ${str(detail.name, tag)}.`, 'success');
      refreshAll();
    } catch (e) {
      showToast(e instanceof ApiError ? e.message || 'Failed to verify email.' : 'Network error.', 'error');
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }

  async function runPassAction(body: Record<string, unknown>, okMsg: string): Promise<boolean> {
    setPassBusy(true);
    try {
      const d = await apiJson<{ ok?: boolean; error?: string }>('/api/admin/economy', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (d?.ok) {
        haptic('tickOn');
        showToast(okMsg, 'success');
        refreshAll();
        return true;
      }
      showToast(d?.error || 'Action failed.', 'error');
      return false;
    } catch (e) {
      showToast(e instanceof ApiError ? e.message : 'Network error.', 'error');
      return false;
    } finally {
      if (aliveRef.current) setPassBusy(false);
    }
  }

  async function revokePass() {
    const tag = typeof userTag === 'string' ? userTag.trim() : '';
    if (!tag) return;
    const ok = await runPassAction({ action: 'revoke_pass', userTag: tag }, `Pass revoked for ${tag}.`);
    if (ok) setConfirmRevoke(false);
  }

  async function adjustTickets() {
    const tag = typeof userTag === 'string' ? userTag.trim() : '';
    if (!tag) return;
    const delta = Math.trunc(Number(ticketDelta));
    if (!Number.isFinite(delta) || delta === 0) {
      showToast('Enter a non-zero integer delta.', 'error');
      return;
    }
    const ok = await runPassAction(
      { action: 'set_tickets', userTag: tag, delta },
      `Tickets ${delta > 0 ? '+' : ''}${delta} for ${tag}.`,
    );
    if (ok) setTicketDelta('');
  }

  // ─── Derived dossier values (web merge: live profile wins over snapshot) ──

  const tag = typeof userTag === 'string' ? userTag.trim() : '';
  const d = detail;
  const pf = profile;
  const passState = pass?.player ?? null;

  const country = str(pf?.country ?? d?.country, '');
  const flag = countryFlag(country);
  const avatarSrc = pf?.avatar ?? d?.avatar ?? null;
  const level = num(pf?.level ?? d?.level, 0);
  const chips = num(pf?.bankedChips ?? d?.bankedChips, 0);
  const clanTagD = pf?.clanTag || d?.clanTag || null;
  const clanRankD = pf?.clanRank || d?.clanRank || null;

  const milestone = milestoneTierForChips(chips);
  const allTiers = MILESTONE_TIERS.filter((t) => t.id !== 'all' && t.id !== 'rookie');
  const realMilestones = Array.isArray(pf?.milestones) ? (pf?.milestones ?? []) : [];
  const realHofEntries = Array.isArray(pf?.hofEntries) ? (pf?.hofEntries ?? []) : [];

  const curSkin = str(pf?.currentSkin ?? d?.currentSkin, '');
  const curTrail = str(pf?.currentTrail ?? d?.currentTrail, '');
  const curDeath = str(pf?.currentDeath ?? d?.currentDeath, '');
  const curFlag = str(pf?.currentFlag ?? d?.currentFlag ?? '', '');
  const curBanner = str(pf?.currentBanner ?? '', '');
  const skinItem = curSkin ? getCosmeticById(curSkin) : undefined;
  const trailItem = curTrail ? getCosmeticById(curTrail) : undefined;
  const deathItem = curDeath ? getCosmeticById(curDeath) : undefined;
  const flagItem = curFlag ? getCosmeticById(curFlag) : undefined;
  const bannerItem = curBanner ? getCosmeticById(curBanner) : undefined;

  // Ranks are shown ONLY when real data exists (web fix: no invented ranks).
  const globalRank = isObj(d) && typeof d.globalRank === 'number' ? d.globalRank : null;
  const countryRank = isObj(d) && typeof d.countryRank === 'number' ? d.countryRank : null;
  const regionalRank = isObj(d) && typeof d.regionalRank === 'number' ? d.regionalRank : null;

  const extracts = pf?.lifetimeExtracts ?? d?.lifetimeExtracts ?? null;
  const deaths = pf?.lifetimeDeaths ?? d?.lifetimeDeaths ?? null;
  const kills = pf?.lifetimeKills ?? d?.lifetimeKills ?? null;
  const bestStreak = pf?.bestStreak ?? d?.bestStreak ?? null;
  const totalEarned = pf?.totalEarned ?? d?.totalEarned ?? null;
  const totalLost = pf?.totalLost ?? d?.totalLost ?? null;
  const biggest = pf?.biggestExtract ?? d?.biggestExtract ?? null;

  const highestExtraction = biggest ? `${fmtChipsIndian(biggest)} c` : '\u2014';
  const successRate =
    extracts != null && deaths != null && extracts + deaths > 0
      ? `${((extracts / (extracts + deaths)) * 100).toFixed(1)}%`
      : '\u2014';
  const totalKills = kills != null ? `${kills.toLocaleString()} Kills` : '\u2014';

  const createdAt = pf?.createdAt ?? d?.createdAt ?? null;
  const lastSeenAt = pf?.lastSeenAt ?? d?.lastSeenAt ?? null;
  const memberSince = createdAt ? memberSinceFmt(createdAt) : null;
  const lastSeen = lastSeenAt ? relativeTime(lastSeenAt) : null;

  const loadoutItems = [
    { label: 'Skin', item: skinItem, fallback: '🐍 Default' },
    { label: 'Trail', item: trailItem, fallback: '✨ None' },
    { label: 'Kill FX', item: deathItem, fallback: '💥 Default' },
    { label: 'Emote', item: flagItem || bannerItem, fallback: '🏆 Default' },
  ];

  const milestoneChips: Array<{ name: string; color: string; date: string }> =
    realMilestones.length > 0
      ? realMilestones
          .map((m) => {
            const tier = allTiers.find((t) => t.id === m.tierId);
            return tier ? { name: tier.badge.split(' ')[0], color: tier.color, date: str(m.createdAt, '') } : null;
          })
          .filter((x): x is { name: string; color: string; date: string } => x !== null)
      : allTiers.filter((t) => chips >= t.minChips).map((t) => ({ name: t.badge.split(' ')[0], color: t.color, date: '' }));

  const socialLinks = [
    { platform: 'Instagram', handle: pf?.instagram, color: '#E4405F', icon: '📸', url: 'https://instagram.com/' },
    { platform: 'YouTube', handle: pf?.youtube, color: '#FF0000', icon: '▶', url: 'https://youtube.com/' },
    { platform: 'Twitch', handle: pf?.twitch, color: '#9146FF', icon: '🎮', url: 'https://twitch.tv/' },
  ];
  const activeSocials = socialLinks.filter((s) => !!s.handle);

  // Admin K/D ratio (web: deaths>0 → 2dp, else kills rounded; NaN → red)
  const dKills = num(d?.lifetimeKills);
  const dDeaths = num(d?.lifetimeDeaths);
  const kd = d ? (dDeaths > 0 ? (dKills / dDeaths).toFixed(2) : dKills.toFixed(0)) : '\u2014';
  const kdNum = Number(kd);
  const kdTone = kdNum >= 2 ? theme.success : kdNum >= 1 ? theme.warning : theme.danger;

  const toastColor = toast ? (toast.tone === 'error' ? theme.danger : toast.tone === 'info' ? theme.info : theme.success) : theme.success;

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <Modal visible={visible && tag.length > 0} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          {/* Header bar — web :394-397: SparklesIcon + PLAYER DOSSIER +
              Crown when the player has real Hall-of-Fame entries (PD1) */}
          <View style={styles.headerBar}>
            <View style={styles.headerTitleRow}>
              <SparklesIcon size={12} color={theme.amber400} />
              <Text style={styles.headerTitle}>PLAYER DOSSIER</Text>
              {realHofEntries.length > 0 ? <CrownIcon size={12} color={theme.yellow400} style={styles.headerCrown} /> : null}
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8}>
              <Text style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          {!isAdmin ? (
            <View style={styles.centerBody}>
              <EmptyState title="RESTRICTED" hint="Admin tools are available to operator accounts only." />
            </View>
          ) : loading ? (
            <Loading label="LOADING DOSSIER…" />
          ) : !d ? (
            <View style={styles.centerBody}>
              <EmptyState title="FAILED TO LOAD" hint="Failed to load player details" />
            </View>
          ) : (
            <>
              {/* Inline toast — always visible regardless of scroll */}
              {toast ? (
                <View style={[styles.toast, { borderLeftColor: toastColor }]}>
                  <Text style={[styles.toastText, { color: toastColor }]}>{toast.text}</Text>
                </View>
              ) : null}

              <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                {/* ── Identity row (dossier) ── */}
                <View style={styles.identityRow}>
                  <View style={styles.avatarWrap}>
                    {avatarSrc && /^(data:|http)/i.test(avatarSrc) ? (
                      <>
                        <Image source={{ uri: avatarSrc }} style={styles.avatarImg} resizeMode="cover" />
                        <Text style={styles.avatarFlagBadge}>{flag}</Text>
                      </>
                    ) : (
                      <Text style={styles.avatarEmoji}>{avatarSrc || flag}</Text>
                    )}
                    <View style={styles.levelBadge}>
                      <Text style={styles.levelBadgeText}>L{level}</Text>
                    </View>
                  </View>
                  <View style={styles.identityMain}>
                    <View style={styles.nameRow}>
                      <Text style={styles.nameText} numberOfLines={1}>
                        {str(pf?.name ?? d.name, tag)}
                      </Text>
                      {clanTagD ? (
                        <MonoPill label={`[${clanTagD}]${clanRankD ? ` ${clanRankD}` : ''}`} color={theme.bronze} />
                      ) : null}
                      {str(d.role) === 'admin' ? (
                        <MonoPill label="ADMIN" color={theme.warning} />
                      ) : (
                        <MonoPill label="PLAYER" color={theme.success} />
                      )}
                      {d.banned === true ? <MonoPill label="BANNED" color={theme.danger} /> : null}
                    </View>
                    <View style={styles.metaRow}>
                      <Text style={styles.tagText}>{str(d.userTag, tag)}</Text>
                      <Text style={styles.dot}>•</Text>
                      <Text style={styles.chipsText}>{fmtChipsIndian(chips)}c</Text>
                      <Text style={styles.dot}>•</Text>
                      <Text style={[styles.milestoneText, { color: milestone.color }]}>{milestone.badge}</Text>
                    </View>
                    {/* Rank pills (only when REAL data exists) + social counts */}
                    <View style={styles.countsRow}>
                      {globalRank != null ? <MonoPill label={`🏆 #${globalRank}`} color={theme.warning} /> : null}
                      {countryRank != null ? <MonoPill label={`${flag} #${countryRank}`} color={theme.success} /> : null}
                      {regionalRank != null ? <MonoPill label={`🌍 #${regionalRank}`} color={theme.bronze} /> : null}
                      <Text style={styles.countText}>👥 {pf?.friendsCount != null ? pf.friendsCount : '\u2014'}</Text>
                      <Text style={styles.countText}>❤️ {num(pf?.followersCount)}</Text>
                      <Text style={styles.countText}>👥 {num(pf?.followingCount)}</Text>
                      <Text style={styles.countText}>⚔️ {num(pf?.rivalsCount)}</Text>
                    </View>
                    {/* Timeline: Since + Last Seen (+ admin email) */}
                    <View style={styles.timelineRow}>
                      {memberSince ? <Text style={styles.timelineText}>Since {memberSince}</Text> : null}
                      {memberSince && lastSeen ? <Text style={styles.timelineText}>•</Text> : null}
                      {lastSeen ? <Text style={styles.timelineText}>⏱ {lastSeen}</Text> : null}
                    </View>
                    {d.email ? <Text style={styles.emailText}>{d.email}</Text> : null}
                  </View>
                </View>

                {/* ── Career Stats (dossier) ── */}
                <View style={{ gap: 6 }}>
                  <MicroLabel>CAREER STATS</MicroLabel>
                  <View style={styles.grid2}>
                    <DossierStat label="Highest Ext." value={highestExtraction} tone={theme.warning} />
                    <DossierStat label="Success Rate" value={successRate} tone={theme.info} />
                    <DossierStat label="Kills" value={totalKills} tone={theme.danger} />
                    {extracts != null ? (
                      <DossierStat label="Extracts" value={String(extracts)} tone={theme.success} />
                    ) : null}
                    {bestStreak != null ? (
                      <DossierStat label="Best Streak" value={`${bestStreak}W`} tone={theme.goldBright} />
                    ) : null}
                    {totalEarned != null ? (
                      <DossierStat
                        label="Total Earned"
                        value={`${(totalEarned / 1_000_000).toFixed(1)}M c`}
                        tone={theme.success}
                      />
                    ) : null}
                    {totalLost != null ? (
                      <DossierStat
                        label="Total Lost"
                        value={`${(totalLost / 1_000_000).toFixed(1)}M c`}
                        tone={theme.danger}
                      />
                    ) : null}
                  </View>
                </View>

                {/* ── Loadout (dossier, inline single box) ── */}
                <View style={{ gap: 6 }}>
                  <MicroLabel>LOADOUT</MicroLabel>
                  <View style={styles.loadoutBox}>
                    <View style={styles.loadoutWrap}>
                      {loadoutItems.map((l) => (
                        <Text key={l.label} style={styles.loadoutItem} numberOfLines={1}>
                          <Text style={styles.loadoutLabel}>{l.label}: </Text>
                          <Text style={styles.loadoutValue}>
                            {l.item ? `${l.item.emoji || ''} ${l.item.name}` : l.fallback}
                          </Text>
                        </Text>
                      ))}
                    </View>
                  </View>
                </View>

                {/* ── Milestones (compact inline chips) ── */}
                {milestoneChips.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    <MicroLabel>
                      MILESTONES ({milestoneChips.length}/{allTiers.length})
                    </MicroLabel>
                    <View style={styles.chipWrap}>
                      {milestoneChips.map((m, i) => (
                        <View
                          key={`${m.name}-${i}`}
                          style={[
                            styles.milestoneChip,
                            { borderColor: withAlpha(m.color, 0x40), backgroundColor: withAlpha(m.color, 0x10) },
                          ]}
                        >
                          <Text style={[styles.milestoneChipText, { color: m.color }]}>{m.name}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {/* ── Social links (dossier handles) ── */}
                {activeSocials.length > 0 ? (
                  <View style={styles.chipWrap}>
                    {activeSocials.map((s) => (
                      <Pressable
                        key={s.platform}
                        onPress={() => {
                          haptic('tickOn');
                          void Linking.openURL(`${s.url}${encodeURIComponent(str(s.handle, ''))}`).catch(() => {});
                        }}
                        style={({ pressed }) => [styles.socialLink, pressed && styles.pressed]}
                      >
                        <Text style={[styles.socialLinkText, { color: s.color }]}>
                          {s.icon} {str(s.handle, '')} ↗
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}

                {/* ── Hall of Fame (if any) ── */}
                {realHofEntries.length > 0 ? (
                  <View style={styles.hofBox}>
                    <Text style={styles.hofTitle}>
                      👑 HALL OF FAME - {realHofEntries.length} INDUCTION{realHofEntries.length !== 1 ? 'S' : ''}
                    </Text>
                    {realHofEntries.slice(0, 2).map((e) => (
                      <View key={str(e.id, `${str(e.inductionType, 'hof')}-${str(e.inductedAt, 'x')}`)} style={styles.hofRow}>
                        <Text style={styles.hofName} numberOfLines={1}>
                          {e.inductionType === 'championship'
                            ? e.title || HOF_BADGE_LABELS[str(e.hofBadge, '')] || 'HOF Inductee'
                            : e.hofBadge || e.title || 'HOF Inductee'}
                        </Text>
                        <Text style={styles.hofChips}>{fmtChipsIndian(num(e.chipsAtInduction))}c</Text>
                      </View>
                    ))}
                    {realHofEntries.length > 2 ? (
                      <Text style={styles.hofMore}>
                        + {realHofEntries.length - 2} more induction{realHofEntries.length - 2 !== 1 ? 's' : ''}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {/* ── PLAYER DETAILS (admin record) ── */}
                <SectionTitle>PLAYER DETAILS</SectionTitle>

                <View style={styles.grid2}>
                  <View style={styles.gridCell}>
                    <Stat label="BANKED CHIPS" value={formatChipsShort(num(d.bankedChips))} tone={theme.warning} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="TOTAL EARNED" value={formatChipsShort(num(d.totalEarned))} tone={theme.success} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="TOTAL LOST" value={formatChipsShort(num(d.totalLost))} tone={theme.danger} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="KILLS" value={dKills.toLocaleString()} tone={theme.warning} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="DEATHS" value={dDeaths.toLocaleString()} tone={theme.mutedForeground} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="K/D RATIO" value={kd} tone={kdTone} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="EXTRACTS" value={num(d.lifetimeExtracts).toLocaleString()} tone={theme.info} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="BEST STREAK" value={num(d.bestStreak).toLocaleString()} tone={theme.goldBright} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="BIGGEST EXTRACT" value={formatChipsShort(num(d.biggestExtract))} tone={theme.success} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="MATCHES" value={num(d.matchCount).toLocaleString()} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="FRIENDS" value={num(d.friendsCount).toLocaleString()} />
                  </View>
                  <View style={styles.gridCell}>
                    <Stat label="CLIPS" value={num(d.clipCount).toLocaleString()} />
                  </View>
                </View>

                {/* Extra stats row */}
                <View style={styles.grid2}>
                  <View style={styles.statWithSub}>
                    <Stat label="DAILY STREAK" value={String(num(d.dailyStreak))} />
                    <Text style={styles.statSub}>
                      {num(d.streakFreezes)} freeze{num(d.streakFreezes) !== 1 ? 's' : ''} remaining
                    </Text>
                  </View>
                  <View style={styles.statWithSub}>
                    <Stat label="GIFTS" value={`${num(d.giftsSent)} / ${num(d.giftsReceived)}`} />
                    <Text style={styles.statSub}>sent / received</Text>
                  </View>
                </View>

                {/* Clan info */}
                {d.clanMembers ? (
                  <Panel style={styles.clanBox}>
                    <MicroLabel style={{ color: theme.warning }}>CLAN</MicroLabel>
                    <Text style={styles.clanName}>{str(d.clanMembers.clanName, '\u2014')}</Text>
                    <Text style={styles.clanCount}>{num(d.clanMembers.memberCount)} members</Text>
                  </Panel>
                ) : null}

                {/* Social links (admin, full URLs) */}
                {d.youtube || d.twitch || d.instagram ? (
                  <Panel style={{ gap: 4 }}>
                    <MicroLabel>SOCIAL LINKS</MicroLabel>
                    {d.youtube ? <AdminLink label="YouTube" url={d.youtube} color={theme.danger} /> : null}
                    {d.twitch ? <AdminLink label="Twitch" url={d.twitch} color={theme.bronze} /> : null}
                    {d.instagram ? <AdminLink label="Instagram" url={d.instagram} color="#F472B6" /> : null}
                  </Panel>
                ) : null}

                {/* Equipped cosmetics */}
                <Panel style={{ gap: 6 }}>
                  <MicroLabel>EQUIPPED COSMETICS</MicroLabel>
                  {curSkin ? (
                    <Text style={styles.cosmeticLine}>
                      Skin: <Text style={styles.cosmeticValue}>{curSkin}</Text>
                    </Text>
                  ) : null}
                  {curTrail ? (
                    <Text style={styles.cosmeticLine}>
                      Trail: <Text style={styles.cosmeticValue}>{curTrail}</Text>
                    </Text>
                  ) : null}
                  {curDeath ? (
                    <Text style={styles.cosmeticLine}>
                      Death FX: <Text style={styles.cosmeticValue}>{curDeath}</Text>
                    </Text>
                  ) : null}
                  {d.unlockedSkins ? (
                    <Text style={styles.cosmeticUnlocked}>
                      {d.unlockedSkins.split(',').length} skin{d.unlockedSkins.split(',').length !== 1 ? 's' : ''} unlocked
                    </Text>
                  ) : null}
                </Panel>

                {/* Referral support */}
                {d.referralCode ? (
                  <Panel style={{ gap: 6 }}>
                    <MicroLabel>REFERRAL CODE</MicroLabel>
                    <Text style={styles.referralCode}>{d.referralCode}</Text>
                    {d.referredBy ? (
                      <Text style={styles.referralLine}>
                        Referred by:{' '}
                        <Text style={styles.referralStrong}>{str(d.referredBy.referrer?.userTag, '\u2014')}</Text>
                        {` (${str(d.referredBy.referrer?.name, '\u2014')}) · ${str(d.referredBy.status, '\u2014')} · ${num(
                          d.referredBy.matchesPlayed,
                        )}/5 matches`}
                      </Text>
                    ) : null}
                    {d.referredPlayers && d.referredPlayers.length > 0 ? (
                      <View style={{ gap: 4 }}>
                        <MicroLabel>REFERRED PLAYERS ({d.referredPlayers.length})</MicroLabel>
                        {d.referredPlayers.map((r) => (
                          <Text key={str(r.referred?.userTag, '\u2014')} style={styles.referralLine}>
                            <Text style={styles.referralStrong}>{str(r.referred?.userTag, '\u2014')}</Text>
                            {` (${str(r.referred?.name, '\u2014')}) · ${str(r.status, '\u2014')} · ${num(
                              r.matchesPlayed,
                            )}/5 matches${num(r.reward) > 0 ? ` · +${formatChipsShort(num(r.reward))}` : ''}`}
                          </Text>
                        ))}
                      </View>
                    ) : null}
                  </Panel>
                ) : null}

                {/* Email verification (support action) */}
                {d.email ? (
                  <Panel style={{ gap: 6 }}>
                    <MicroLabel>EMAIL VERIFICATION</MicroLabel>
                    <Text style={styles.emailText} numberOfLines={1}>
                      {d.email}
                    </Text>
                    <View style={styles.rowBetween}>
                      {d.emailVerified ? (
                        <Text style={styles.verifiedText}>✓ Verified</Text>
                      ) : (
                        <>
                          <Text style={styles.notVerifiedText}>✗ Not verified</Text>
                          <GoldButton
                            small
                            label="MARK VERIFIED"
                            disabled={busy}
                            onPress={() => void verifyEmail()}
                            style={styles.markBtn}
                          />
                        </>
                      )}
                    </View>
                    {!d.emailVerified ? (
                      <Text style={styles.verifyNote}>
                        Support action for bounced verification emails. Does not grant the +850 bonus.
                      </Text>
                    ) : null}
                  </Panel>
                ) : null}

                {/* Account dates */}
                <Panel style={{ gap: 6 }}>
                  <Row
                    left={<MicroLabel>JOINED</MicroLabel>}
                    right={<Text style={styles.dateValue}>{d.createdAt ? timeAgo(d.createdAt) : '\u2014'}</Text>}
                  />
                  <Row
                    left={<MicroLabel>LAST SEEN</MicroLabel>}
                    right={<Text style={styles.dateValue}>{d.lastSeenAt ? timeAgo(d.lastSeenAt) : '\u2014'}</Text>}
                  />
                </Panel>

                {/* ── MODERATION ── */}
                <SectionTitle>MODERATION</SectionTitle>

                {/* Pass & Tickets (admin economy tools) */}
                <Panel style={{ gap: 10 }}>
                  <View style={styles.rowBetween}>
                    <MicroLabel style={{ color: theme.goldBright }}>👑 PASS & TICKETS</MicroLabel>
                    <Pressable
                      onPress={() => {
                        haptic('tickOn');
                        refreshAll();
                      }}
                      style={({ pressed }) => [styles.refreshBtn, pressed && styles.pressed]}
                      hitSlop={6}
                    >
                      <Text style={styles.refreshText}>↻</Text>
                    </Pressable>
                  </View>

                  {loading && !passState ? (
                    <Loading />
                  ) : !passState ? (
                    <Text style={styles.passError}>Could not load pass state.</Text>
                  ) : (
                    <>
                      {/* State row */}
                      <View style={styles.grid3}>
                        <View style={styles.passCell}>
                          <Text style={styles.passCellLabel}>AD-FREE PASS</Text>
                          <Text
                            style={[
                              styles.passCellValue,
                              { color: passState.passActive ? theme.success : theme.mutedForeground },
                            ]}
                          >
                            {passState.passActive && passState.adFreeUntil ? fmtDaysLeft(passState.adFreeUntil) : 'None'}
                          </Text>
                        </View>
                        <View style={styles.passCell}>
                          <Text style={styles.passCellLabel}>AD WINDOW</Text>
                          <Text
                            style={[
                              styles.passCellValue,
                              { color: passState.windowActive ? theme.goldBright : theme.mutedForeground },
                            ]}
                          >
                            {passState.windowActive && passState.adUnlockUntil
                              ? fmtDaysLeft(passState.adUnlockUntil)
                              : 'Closed'}
                          </Text>
                        </View>
                        <View style={styles.passCell}>
                          <Text style={styles.passCellLabel}>TICKETS</Text>
                          <Text style={[styles.passCellValue, { color: theme.warning }]}>{num(passState.tickets)}</Text>
                        </View>
                      </View>

                      {/* Grant / revoke */}
                      <View style={{ gap: 8 }}>
                        <MicroLabel>PASS PLAN</MicroLabel>
                        <View style={styles.chipWrap}>
                          {plans.map((pl) => (
                            <Pressable
                              key={pl.sku}
                              onPress={() => {
                                haptic('tickOn');
                                setSku(pl.sku);
                              }}
                              style={[styles.planChip, sku === pl.sku && styles.planChipActive]}
                            >
                              <Text style={[styles.planChipText, sku === pl.sku && styles.planChipTextActive]}>
                                {pl.label} (+{pl.tickets} 🎟)
                              </Text>
                            </Pressable>
                          ))}
                          {plans.length === 0 ? <Text style={styles.planEmpty}>No plans available.</Text> : null}
                        </View>
                        <View style={styles.btnRow}>
                          <GoldButton
                            small
                            label={passBusy ? '…' : 'GRANT'}
                            disabled={passBusy || !sku}
                            onPress={() => void runPassAction({ action: 'grant_pass', userTag: tag, sku }, `Pass ${sku} granted to ${tag}.`)}
                            style={styles.growBtn}
                          />
                          {passState.passActive ? (
                            confirmRevoke ? (
                              <View style={styles.revokeRow}>
                                <ActionBtn
                                  tone="danger"
                                  label="SURE?"
                                  disabled={passBusy}
                                  onPress={() => void revokePass()}
                                  style={styles.growBtn}
                                />
                                <GhostButton label="NO" onPress={() => setConfirmRevoke(false)} style={styles.noBtn} />
                              </View>
                            ) : (
                              <ActionBtn
                                tone="danger"
                                label="REVOKE"
                                disabled={passBusy}
                                onPress={() => setConfirmRevoke(true)}
                                style={styles.growBtn}
                              />
                            )
                          ) : null}
                          {passState.windowActive ? (
                            <ActionBtn
                              tone="warning"
                              label="CLEAR WINDOW"
                              disabled={passBusy}
                              onPress={() =>
                                void runPassAction(
                                  { action: 'clear_ad_unlock', userTag: tag },
                                  `Ad window cleared for ${tag}.`,
                                )
                              }
                              style={styles.growBtn}
                            />
                          ) : null}
                        </View>
                      </View>

                      {/* Tickets adjust */}
                      <View style={{ gap: 6 }}>
                        <MicroLabel>ADJUST TICKETS</MicroLabel>
                        <View style={styles.btnRow}>
                          <TextInput
                            style={[styles.input, styles.ticketInput]}
                            value={ticketDelta}
                            onChangeText={setTicketDelta}
                            placeholder="+10 / -5"
                            placeholderTextColor={theme.mutedForeground}
                            keyboardType="numbers-and-punctuation"
                          />
                          <GoldButton
                            small
                            label={passBusy ? '…' : 'APPLY'}
                            disabled={passBusy || !ticketDelta.trim()}
                            onPress={() => void adjustTickets()}
                            style={styles.growBtn}
                          />
                        </View>
                        <Text style={styles.ledgerNote}>ledgers as admin_grant / admin_revoke</Text>
                      </View>

                      {/* History */}
                      {(pass?.orders?.length || pass?.ledger?.length) ? (
                        <View style={{ gap: 4 }}>
                          {(pass?.orders ?? []).map((o) => (
                            <View key={str(o.id, str(o.createdAt, 'o'))} style={styles.historyRow}>
                              <Text style={styles.historyStore}>{str(o.store, '\u2014')}</Text>
                              <Text style={styles.historySku}>
                                {str(o.sku, '\u2014')} ({num(o.durationDays)}d)
                              </Text>
                              <Text style={styles.historyTickets}>+{num(o.ticketsGranted)}🎟</Text>
                              <Text style={styles.historyWhen}>{o.createdAt ? fmtWhen(o.createdAt) : '\u2014'}</Text>
                            </View>
                          ))}
                          {(pass?.ledger ?? []).map((l) => (
                            <View key={str(l.id, str(l.createdAt, 'l'))} style={styles.historyRow}>
                              <Text style={[styles.historyDelta, { color: num(l.delta) > 0 ? theme.success : theme.danger }]}>
                                {num(l.delta) > 0 ? `+${num(l.delta)}` : num(l.delta)} tickets
                              </Text>
                              <Text style={styles.historySku}>{str(l.reason, '\u2014')}</Text>
                              <Text style={styles.historyWhen}>{l.createdAt ? fmtWhen(l.createdAt) : '\u2014'}</Text>
                            </View>
                          ))}
                        </View>
                      ) : null}
                    </>
                  )}
                </Panel>

                {/* Chip modification */}
                <Panel style={{ gap: 8 }}>
                  <MicroLabel>CHIP MODIFICATION</MicroLabel>
                  <View style={styles.btnRow}>
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      value={chipAmount}
                      onChangeText={(t) => setChipAmount(t.replace(/[^0-9]/g, ''))}
                      placeholder="Amount"
                      placeholderTextColor={theme.mutedForeground}
                      keyboardType="number-pad"
                    />
                    <GoldButton
                      small
                      label={busy ? '…' : 'ADD'}
                      disabled={busy || !chipAmount.trim()}
                      onPress={() => void modifyChips('add')}
                      style={styles.growBtn}
                    />
                    <ActionBtn
                      tone="danger"
                      label={busy ? '…' : 'REMOVE'}
                      disabled={busy || !chipAmount.trim()}
                      onPress={() => void modifyChips('remove')}
                      style={styles.growBtn}
                    />
                  </View>
                  <Text style={styles.balanceNote}>
                    Current balance: <Text style={styles.balanceValue}>{formatChipsShort(num(d.bankedChips))}</Text> chips
                  </Text>
                </Panel>

                {/* Ban / Unban */}
                <Panel style={{ gap: 8 }}>
                  <MicroLabel>ACCOUNT ACTION</MicroLabel>
                  <ActionBtn
                    tone={d.banned ? 'success' : 'danger'}
                    label={busy ? '…' : d.banned ? 'UNBAN PLAYER' : 'BAN PLAYER'}
                    disabled={busy}
                    onPress={() => void banToggle()}
                    style={{ width: '100%' }}
                  />
                  {d.banned ? (
                    <Text style={styles.bannedNote}>This player is currently banned from the game</Text>
                  ) : null}
                </Panel>
              </ScrollView>

              {/* Footer action bar (dossier social actions — fixed like the web) */}
              <View style={styles.footer}>
                {isRival ? (
                  <Pressable
                    disabled={rivalToFriendLoading}
                    onPress={() => void handleRivalToFriend()}
                    style={({ pressed }) => [
                      styles.rivalFriendBtn,
                      pressed && styles.pressed,
                      rivalToFriendLoading && styles.disabled,
                    ]}
                  >
                    <Text style={styles.rivalFriendText}>
                      {rivalToFriendLoading ? 'Processing...' : 'Turn Rival -> Friend'}
                    </Text>
                  </Pressable>
                ) : null}
                <View style={styles.footerGrid}>
                  <FooterBtn
                    label={followLoading ? '...' : isFollowing ? 'UNFOLLOW' : 'FOLLOW'}
                    variant={isFollowing ? 'tintDanger' : 'solidDanger'}
                    disabled={followLoading}
                    onPress={() => void handleFollowToggle()}
                  />
                  <FooterBtn
                    label={rivalLoading ? '...' : isRival ? 'UNRIVAL' : 'RIVAL'}
                    variant={isRival ? 'tintWarning' : 'solidWarning'}
                    disabled={rivalLoading}
                    onPress={() => void handleRivalToggle()}
                  />
                  <FooterBtn
                    label={friendRequested ? 'SENT' : 'FRIEND'}
                    variant={friendRequested ? 'tintSuccess' : 'solidSuccess'}
                    onPress={() => void handleAddFriend()}
                  />
                  <FooterBtn
                    label={blockLoading ? '...' : blocked ? 'UNBLOCK' : 'BLOCK'}
                    variant={blocked ? 'faintSuccess' : 'faintDanger'}
                    disabled={blockLoading}
                    onPress={() => void handleBlockToggle()}
                  />
                </View>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

// ─── Styles ──────────────────────────────────────────────────────────────────

// Theme-reactive stylesheet: module-scope StyleSheet.create bakes import-time
// (dark) token values forever — makeStyles + useStyles rebuilds on theme flip
// (PD2: slate-950 surfaces + amber/yellow hexes tokenized so light flips).
function makeStyles() {
  return StyleSheet.create({
  backdrop: {
    flex: 1,
    // web bg-slate-950/85 — light flips to a white veil (html.light slate-950
    // → #fef8ee at the same 85% translucency; solid cardAlt would kill the dim)
    backgroundColor: getThemeMode() === 'light' ? 'rgba(255,255,255,0.85)' : 'rgba(2,6,23,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  sheet: {
    width: '100%',
    height: '88%',
    backgroundColor: theme.slate900, // web card bg-slate-900
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800
    overflow: 'hidden',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12, // px-3
    paddingVertical: 6, // py-1.5
    borderBottomWidth: 1,
    borderBottomColor: theme.border, // border-slate-800
    backgroundColor: theme.cardAlt, // bg-slate-950/60 (light #fef8ee)
  },
  // text-[11px] font-bold text-amber-300 font-mono — SparklesIcon + title +
  // optional CrownIcon row (web :394-397, PD1)
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerTitle: { color: theme.amber300, fontSize: 11, fontWeight: '700', fontFamily: monoFamily('700') },
  headerCrown: { marginLeft: 4 }, // web ml-1 on the crown
  closeBtn: { padding: 4, borderRadius: 6 }, // p-1 rounded-md
  closeText: { color: theme.mutedForeground, fontSize: 14 },
  toast: {
    marginHorizontal: 12,
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    borderLeftWidth: 3,
    backgroundColor: theme.cardAlt,
  },
  toastText: { fontSize: 12, lineHeight: 16 },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, gap: 14, paddingBottom: 24 },
  centerBody: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },

  // Identity
  identityRow: { flexDirection: 'row', gap: 10 },
  // w-11 h-11 rounded-xl bg-slate-950 border-amber-500/30
  avatarWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.slate950,
    borderWidth: 1,
    borderColor: withAlpha(theme.warning, 0x4d), // border-amber-500/30
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImg: { width: '100%', height: '100%', borderRadius: 12 },
  avatarEmoji: { fontSize: 22 },
  avatarFlagBadge: { position: 'absolute', bottom: 0, right: 0, fontSize: 10 },
  // bg-amber-600 border-amber-400 rounded (4) — web L{level} chip
  levelBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: '#D97707',
    borderRadius: 4,
    borderWidth: 1,
    borderColor: theme.amber400,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  levelBadgeText: { color: '#FFFFFF', fontSize: 8, fontWeight: '700', fontFamily: monoFamily('700') },
  identityMain: { flex: 1, gap: 3 },
  nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  nameText: { color: theme.foreground, fontSize: 14, fontWeight: '900', flexShrink: 1 }, // text-sm font-black
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  // font-mono text-amber-400 text-[10px]
  tagText: { color: theme.amber400, fontSize: 10, fontFamily: monoFamily('400') },
  dot: { color: theme.mutedForeground, fontSize: 10 },
  // font-mono font-bold text-emerald-400 text-[10px]
  chipsText: { color: theme.emerald400, fontSize: 10, fontWeight: '700', fontFamily: monoFamily('700') },
  milestoneText: { fontSize: 10, fontWeight: '700' },
  countsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  // text-[9px] font-mono text-slate-400
  countText: { color: theme.mutedForeground, fontSize: 9, fontFamily: monoFamily('400') },
  timelineRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  // text-[9px] text-slate-600 font-mono
  timelineText: { color: theme.slate600, fontSize: 9, fontFamily: monoFamily('400') },
  emailText: { color: theme.mutedForeground, fontSize: 10 },

  // Grids & stat cells
  grid2: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  gridCell: { flexBasis: '47%', flexGrow: 1 },
  dossierStat: {
    flexBasis: '47%',
    flexGrow: 1,
    backgroundColor: theme.cardAlt, // bg-slate-950/80 (light #fef8ee)
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800/60
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    gap: 1,
  },
  dossierStatLabel: { color: theme.info, fontSize: 9, fontWeight: '700', textTransform: 'uppercase' }, // text-slate-500
  dossierStatValue: { color: theme.foreground, fontSize: 11, fontWeight: '700', fontFamily: monoFamily('700') }, // font-mono font-bold
  statWithSub: { flexBasis: '47%', flexGrow: 1, gap: 2 },
  statSub: { color: theme.mutedForeground, fontSize: 9 },

  // Loadout
  loadoutBox: {
    backgroundColor: theme.cardAlt, // bg-slate-950/80 (light #fef8ee)
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800/60
    borderRadius: 8,
    padding: 8,
  },
  loadoutWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  loadoutItem: { fontSize: 9 },
  loadoutLabel: { color: theme.slate600 }, // text-slate-600
  loadoutValue: { color: theme.slate300, fontWeight: '700', fontFamily: monoFamily('700') }, // font-mono font-bold text-slate-300

  // Chips / pills / socials
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  pill: { borderRadius: 6, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start' },
  pillText: { fontSize: 9, fontWeight: '700' },
  milestoneChip: { borderRadius: 6, borderWidth: 1, paddingHorizontal: 6, paddingVertical: 2 },
  milestoneChipText: { fontSize: 9, fontWeight: '700' },
  socialLink: {
    borderRadius: 6,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 10,
    minHeight: 44,
    justifyContent: 'center',
  },
  socialLinkText: { fontSize: 10, fontWeight: '700' },

  // Hall of Fame — bg-yellow-500/5 border-yellow-500/15
  hofBox: {
    backgroundColor: 'rgba(234,179,8,0.05)',
    borderWidth: 1,
    borderColor: 'rgba(234,179,8,0.15)',
    borderRadius: 8,
    padding: 8,
    gap: 4,
  },
  hofTitle: { color: theme.yellow400, fontSize: 9, fontWeight: '700', letterSpacing: 1 }, // text-yellow-400
  hofRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  hofName: { color: theme.yellow300, fontWeight: '700', fontSize: 10, flexShrink: 1 }, // text-yellow-200 (light #B45309)
  hofChips: { color: theme.emerald400, fontWeight: '700', fontSize: 10, fontFamily: monoFamily('400') }, // text-emerald-400 font-mono
  hofMore: { color: 'rgba(234,179,8,0.8)', fontSize: 9 }, // text-yellow-500/80

  // Clan / cosmetics / referral / email / dates
  clanBox: {
    borderColor: withAlpha(theme.warning, 0x33),
    backgroundColor: 'rgba(245,158,11,0.05)',
    gap: 4,
  },
  clanName: { color: theme.warning, fontWeight: '800', fontSize: 13 },
  clanCount: { color: theme.mutedForeground, fontSize: 11 },
  adminLinkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  adminLinkText: { fontSize: 12, fontWeight: '700' },
  cosmeticLine: { color: theme.mutedForeground, fontSize: 11 },
  cosmeticValue: { color: theme.foreground, fontWeight: '700' },
  cosmeticUnlocked: { color: theme.mutedForeground, fontSize: 10 },
  referralCode: { color: theme.success, fontWeight: '800', fontSize: 12 },
  referralLine: { color: theme.mutedForeground, fontSize: 10, lineHeight: 14 },
  referralStrong: { color: theme.foreground, fontWeight: '700' },
  verifiedText: { color: theme.success, fontWeight: '800', fontSize: 11 },
  notVerifiedText: { color: theme.warning, fontWeight: '800', fontSize: 11 },
  verifyNote: { color: theme.mutedForeground, fontSize: 9 },
  markBtn: { paddingVertical: 8, paddingHorizontal: 12 },
  dateValue: { color: theme.foreground, fontSize: 12, fontWeight: '700' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },

  // Pass & Tickets
  refreshBtn: { paddingHorizontal: 10, paddingVertical: 6, minHeight: 44, justifyContent: 'center' },
  refreshText: { color: theme.mutedForeground, fontSize: 16 },
  passError: { color: theme.danger, fontSize: 10 },
  grid3: { flexDirection: 'row', gap: 8 },
  passCell: {
    flex: 1,
    backgroundColor: theme.background,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 2,
  },
  passCellLabel: { color: theme.mutedForeground, fontSize: 8, fontWeight: '700' },
  passCellValue: { fontSize: 11, fontWeight: '800' },
  planChip: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: theme.cardAlt,
  },
  planChipActive: { borderColor: theme.primary, backgroundColor: withAlpha(theme.primary, 0x1a) },
  planChipText: { color: theme.foreground, fontSize: 10, fontWeight: '700' },
  planChipTextActive: { color: theme.goldBright },
  planEmpty: { color: theme.mutedForeground, fontSize: 10 },
  btnRow: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  revokeRow: { flexDirection: 'row', gap: 6, flex: 1 },
  growBtn: { flex: 1, minHeight: 44 },
  noBtn: { minWidth: 64 },
  ledgerNote: { color: theme.mutedForeground, fontSize: 9 },
  historyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: theme.background,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 6,
  },
  historyStore: { color: theme.warning, fontSize: 9 },
  historySku: { color: theme.mutedForeground, fontSize: 9, flexShrink: 1 },
  historyTickets: { color: theme.goldBright, fontSize: 9 },
  historyDelta: { fontSize: 9, fontWeight: '700' },
  historyWhen: { color: theme.mutedForeground, fontSize: 9 },

  // Chips / ban
  input: {
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    color: theme.foreground,
    fontSize: 13,
    minHeight: 44,
  },
  ticketInput: { width: 110 },
  balanceNote: { color: theme.mutedForeground, fontSize: 10 },
  balanceValue: { color: theme.warning, fontWeight: '800' },
  bannedNote: { color: theme.danger, fontSize: 9, textAlign: 'center' },

  // Footer action bar — web px-3 py-2 border-t border-slate-800 bg-slate-950/40
  footer: {
    borderTopWidth: 1,
    borderTopColor: theme.border,
    backgroundColor: theme.cardAlt, // bg-slate-950/40 (light #fef8ee)
    padding: 10,
    gap: 8,
  },
  rivalFriendBtn: {
    borderWidth: 1,
    borderColor: withAlpha(theme.warning, 0x4d),
    backgroundColor: withAlpha(theme.warning, 0x26),
    borderRadius: 10,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rivalFriendText: { color: theme.foreground, fontSize: 11, fontWeight: '800' },
  footerGrid: { flexDirection: 'row', gap: 6 },
  footerBtn: {
    flex: 1,
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  footerBtnText: { fontSize: 10, fontWeight: '800' },

  // Shared
  actionBtn: {
    borderRadius: 10,
    borderWidth: 1,
    minHeight: 44,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.cardAlt,
  },
  actionBtnText: { fontSize: 11, fontWeight: '800' },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  disabled: { opacity: 0.5 },
  });
}

export default PlayerInspectorModal;
