// ============================================================================
// PublicDossierModal.tsx — public PLAYER DOSSIER for any signed-in user
// ============================================================================
// Native port of the DOSSIER portion of the web's player-inspector-modal.tsx
// (identity row, rank pills when real data exists, social counts, timeline,
// career stats, loadout, milestone chips, social handles, Hall of Fame, and
// the Follow / Rival / Friend / Block + Turn-Rival→Friend action bar with
// verbatim web toasts). This is the modal the web Clans "Inspect" tap opens —
// unlike PlayerInspectorModal.tsx (admin-only), this surface works for every
// signed-in player and calls NO /api/admin/* endpoint:
//   GET    /api/player/public-profile?tag=   (public data, no auth required)
//   GET    /api/friends/list                 (block/friend state checks)
//   GET    /api/player/follow?tag=           (following check)
//   GET    /api/rivals?check=                (rival check)
//   POST   /api/player/follow                (toggle follow)
//   POST   /api/rivals                       (add/remove rival)
//   POST   /api/friends/request              (send friend request)
//   DELETE /api/friends/request?userTag=     (cancel friend request)
//   POST   /api/friends/block                (block)
//   DELETE /api/friends/block?userTag=       (unblock)
// Admin-only data/actions (role badges, pass tools, chip mods, ban) stay in
// PlayerInspectorModal.tsx.
//
// Theme mapping (same as PlayerInspectorModal): slate-950/900 →
// theme.background/card, emerald → theme.success, amber/yellow →
// theme.warning/goldBright, red/rose → theme.danger, bronze → theme.bronze,
// info → theme.info.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Modal,
  Pressable,
  ScrollView,
  Image,
  Linking,
  StyleSheet,
} from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { monoFamily } from '@/lib/fonts';
import { theme, useStyles, getThemeMode, MicroLabel, Loading, EmptyState } from '@/components/ui';
import { SparklesIcon, CrownIcon } from '@/lib/icons';
import { useAuth } from '@/state/AuthProvider';
import { fmtChipsIndian } from '@/lib/format-chips';
import { haptic } from '@/lib/haptics';
import {
  countryFlag,
  milestoneTierForChips,
  getCosmeticById,
  MILESTONE_TIERS,
} from '@/lib/game-config';

// ─── Props ───────────────────────────────────────────────────────────────────

interface PublicDossierModalProps {
  visible: boolean;
  /** userTag of the player to inspect (null → modal stays closed). */
  userTag: string | null;
  onClose: () => void;
}

// ─── API payload shapes (defensive — the server owns these) ──────────────────

interface PublicProfile {
  name?: string;
  userTag?: string;
  country?: string;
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

// ─── Modal ───────────────────────────────────────────────────────────────────

export function PublicDossierModal({ visible, userTag, onClose }: PublicDossierModalProps) {
  const styles = useStyles(makeStyles); // theme-reactive stylesheet (rebuilt on light/dark flips)
  const { player: me } = useAuth();
  const signedIn = !!me?.userTag;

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
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [loading, setLoading] = useState(false);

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

  // One fetch pass: public dossier + social state checks (signed-in only).
  const fetchData = useCallback(
    async (tag: string, reset: boolean) => {
      const fetchId = ++fetchIdRef.current;
      if (reset) {
        // Reset per-target state (web resets when the inspected player changes)
        setFriendRequested(false);
        setBlocked(false);
        setIsFollowing(false);
        setIsRival(false);
        setRivalToFriendLoading(false);
        setToast(null);
        setProfile(null);
        setLoading(true);
      }
      // The public profile is public data (no auth); the social state checks
      // need a session — skipped entirely when signed out.
      const followJob: Promise<{ following?: boolean } | null> = signedIn
        ? apiJson<{ following?: boolean }>(`/api/player/follow?tag=${encodeURIComponent(tag)}`)
        : Promise.resolve(null);
      const friendsJob: Promise<FriendsList | null> = signedIn
        ? apiJson<FriendsList>('/api/friends/list')
        : Promise.resolve(null);
      const rivalsJob: Promise<{ isRival?: boolean } | null> = signedIn
        ? apiJson<{ isRival?: boolean }>(`/api/rivals?check=${encodeURIComponent(tag)}`)
        : Promise.resolve(null);
      const [d, fw, fl, rv] = await Promise.allSettled([
        apiJson<PublicProfile>(`/api/player/public-profile?tag=${encodeURIComponent(tag)}`),
        followJob,
        friendsJob,
        rivalsJob,
      ]);
      if (!aliveRef.current || fetchIdRef.current !== fetchId) return;
      if (d.status === 'fulfilled' && isObj(d.value)) setProfile(d.value as PublicProfile);
      if (fl.status === 'fulfilled' && fl.value) {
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
    },
    [signedIn],
  );

  // Load (or reload) the dossier whenever the sheet opens for a tag.
  useEffect(() => {
    if (!visible) return;
    const tag = typeof userTag === 'string' ? userTag.trim() : '';
    if (!tag) return;
    void fetchData(tag, true);
  }, [visible, userTag, fetchData]);

  // ── Social handlers (verbatim ports of the web inspector) ─────────────────

  const displayName = str(profile?.name, str(userTag, '?'));

  // Signed-out guard — the dossier is viewable by anyone, but the social
  // actions need a session (the web relies on the API 401s; we fail fast).
  function requireSignIn(): boolean {
    if (signedIn) return true;
    showToast('Sign in to use social actions.', 'info');
    return false;
  }

  async function handleAddFriend() {
    if (!userTag || !requireSignIn()) return;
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
    if (!userTag || !requireSignIn()) return;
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
    if (!userTag || !requireSignIn()) return;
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
    if (!userTag || !requireSignIn()) return;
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
    if (!userTag || !requireSignIn()) return;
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

  // ─── Derived dossier values (public profile only — no admin snapshot) ──────

  const tag = typeof userTag === 'string' ? userTag.trim() : '';
  const pf = profile;

  const country = str(pf?.country, '');
  const flag = countryFlag(country);
  const avatarSrc = pf?.avatar ?? null;
  const level = num(pf?.level, 0);
  const chips = num(pf?.bankedChips, 0);
  const clanTagD = pf?.clanTag ?? null;
  const clanRankD = pf?.clanRank ?? null;

  const milestone = milestoneTierForChips(chips);
  const allTiers = MILESTONE_TIERS.filter((t) => t.id !== 'all' && t.id !== 'rookie');
  const realMilestones = Array.isArray(pf?.milestones) ? (pf?.milestones ?? []) : [];
  const realHofEntries = Array.isArray(pf?.hofEntries) ? (pf?.hofEntries ?? []) : [];

  // Ranks are shown ONLY when the public profile actually carries them
  // (web fix: no invented "#1 in the world" fallback).
  const globalRank = isObj(pf) && typeof pf.globalRank === 'number' ? pf.globalRank : null;
  const countryRank = isObj(pf) && typeof pf.countryRank === 'number' ? pf.countryRank : null;
  const regionalRank = isObj(pf) && typeof pf.regionalRank === 'number' ? pf.regionalRank : null;

  const extracts = pf?.lifetimeExtracts ?? null;
  const deaths = pf?.lifetimeDeaths ?? null;
  const kills = pf?.lifetimeKills ?? null;
  const bestStreak = pf?.bestStreak ?? null;
  const totalEarned = pf?.totalEarned ?? null;
  const totalLost = pf?.totalLost ?? null;
  const biggest = pf?.biggestExtract ?? null;

  const highestExtraction = biggest ? `${fmtChipsIndian(biggest)} c` : '\u2014';
  const successRate =
    extracts != null && deaths != null && extracts + deaths > 0
      ? `${((extracts / (extracts + deaths)) * 100).toFixed(1)}%`
      : '\u2014';
  const totalKills = kills != null ? `${kills.toLocaleString()} Kills` : '\u2014';

  const createdAt = pf?.createdAt ?? null;
  const lastSeenAt = pf?.lastSeenAt ?? null;
  const memberSince = createdAt ? memberSinceFmt(createdAt) : null;
  const lastSeen = lastSeenAt ? relativeTime(lastSeenAt) : null;

  // Inline loadout items
  const skinItem = pf?.currentSkin ? getCosmeticById(pf.currentSkin) : undefined;
  const trailItem = pf?.currentTrail ? getCosmeticById(pf.currentTrail) : undefined;
  const deathItem = pf?.currentDeath ? getCosmeticById(pf.currentDeath) : undefined;
  const flagItem = pf?.currentFlag ? getCosmeticById(pf.currentFlag) : undefined;
  const bannerItem = pf?.currentBanner ? getCosmeticById(pf.currentBanner) : undefined;
  const loadoutItems = [
    { label: 'Skin', item: skinItem, fallback: '🐍 Default' },
    { label: 'Trail', item: trailItem, fallback: '✨ None' },
    { label: 'Kill FX', item: deathItem, fallback: '💥 Default' },
    { label: 'Emote', item: flagItem || bannerItem, fallback: '🏆 Default' },
  ];

  // Milestone badges (from DB, compact) — real milestones win over derived
  const milestoneChips: Array<{ name: string; color: string }> =
    realMilestones.length > 0
      ? realMilestones
          .map((m) => {
            const tier = allTiers.find((t) => t.id === m.tierId);
            return tier ? { name: tier.badge.split(' ')[0], color: tier.color } : null;
          })
          .filter((x): x is { name: string; color: string } => x !== null)
      : allTiers.filter((t) => chips >= t.minChips).map((t) => ({ name: t.badge.split(' ')[0], color: t.color }));

  // Social handles (dossier)
  const socialLinks = [
    { platform: 'Instagram', handle: pf?.instagram, color: '#E4405F', icon: '📸', url: 'https://instagram.com/' },
    { platform: 'YouTube', handle: pf?.youtube, color: '#FF0000', icon: '▶', url: 'https://youtube.com/' },
    { platform: 'Twitch', handle: pf?.twitch, color: '#9146FF', icon: '🎮', url: 'https://twitch.tv/' },
  ];
  const activeSocials = socialLinks.filter((s) => !!s.handle);

  const toastColor = toast
    ? toast.tone === 'error'
      ? theme.danger
      : toast.tone === 'info'
        ? theme.info
        : theme.success
    : theme.success;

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

          {/* Inline toast — always visible regardless of scroll */}
          {toast ? (
            <View style={[styles.toast, { borderLeftColor: toastColor }]}>
              <Text style={[styles.toastText, { color: toastColor }]}>{toast.text}</Text>
            </View>
          ) : null}

          {loading ? (
            <Loading label="LOADING DOSSIER…" />
          ) : !pf ? (
            <View style={styles.centerBody}>
              <EmptyState title="FAILED TO LOAD" hint="Could not load this player's public dossier." />
            </View>
          ) : (
            <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
              {/* ── Identity row ── */}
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
                      {str(pf.name, tag)}
                    </Text>
                    {clanTagD ? (
                      <MonoPill label={`[${clanTagD}]${clanRankD ? ` ${clanRankD}` : ''}`} color={theme.bronze} />
                    ) : null}
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.tagText}>{str(pf.userTag, tag)}</Text>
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
                    <Text style={styles.countText}>
                      👥 {pf.friendsCount != null ? pf.friendsCount : '\u2014'}
                    </Text>
                    <Text style={styles.countText}>❤️ {num(pf.followersCount)}</Text>
                    <Text style={styles.countText}>👥 {num(pf.followingCount)}</Text>
                    <Text style={styles.countText}>⚔️ {num(pf.rivalsCount)}</Text>
                  </View>
                  {/* Timeline: Since + Last Seen */}
                  <View style={styles.timelineRow}>
                    {memberSince ? <Text style={styles.timelineText}>Since {memberSince}</Text> : null}
                    {memberSince && lastSeen ? <Text style={styles.timelineText}>•</Text> : null}
                    {lastSeen ? <Text style={styles.timelineText}>⏱ {lastSeen}</Text> : null}
                  </View>
                </View>
              </View>

              {/* ── Career Stats ── */}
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

              {/* ── Loadout (inline single box) ── */}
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

              {/* ── Social handles ── */}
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
            </ScrollView>
          )}

          {/* Footer action bar (social actions — fixed like the web; works off
              the tag alone, so it stays available even if the profile load
              failed. Signed-out taps get a sign-in toast instead of a doomed
              request.) */}
          {!loading ? (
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
          ) : null}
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

  // Grids & stat cells
  grid2: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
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
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  disabled: { opacity: 0.5 },
  });
}

export default PublicDossierModal;
