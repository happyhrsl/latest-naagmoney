// ============================================================================
// ProfilePanel.tsx — "Agent Profile" panel, web-exact port of
// venom-arena-client/src/components/panels/player-profile.tsx (mobile 390px).
//
// STRUCTURE (web :924-1202 + tab content): ONE full-bleed root card
// (bg-slate-950/60 border-slate-900 rounded-2xl p-2.5) containing
//   1. identity header (border-b pb-2.5 mb-2.5): avatar 48 + Lvl badge
//      (-4px offsets), name row (name 16/24 + No Clan pill r8 + country mono
//      inline) wrapping onto the Generate-Profile-Card pill (r10), Ledger Tag
//      row + copy 14 + Global Standing, member-since/last-active meta row,
//      social chips, then the right column: Level Progress card (r14 p-2,
//      single label row, track h-8 p-2) + Sign Out (h-40 r14);
//   2. tab nav (gap-1.5 pb-2 border-b mb-2.5): two r14 pills px-2.5 py-1
//      text-[11px] with 12px icons (web :1175-1201);
//   3. stats tab (space-y-6 = 24px): guest/email banners, stat grid
//      (grid-cols-2 gap-2.5, stat-card.tsx p-2 r14 with 11/24-strut sub
//      labels), referral (registered), milestones, guardrails, security
//      (registered), danger zone, identity-lock policy banner (p-2 r14 flex);
//   4. history tab (space-y-3 = 12px): MatchHistorySection.
// Light mode pairs mirror html.light overrides in web globals.css:
// bg-slate-950/60→#FEF8EE, border-slate-900→#FDE68A, bg-slate-900/60→#FFF,
// rounded-full tracks→#E2E8F0/#CBD5E1, red-950/20→#FEF2F2 + #FCA5A5,
// policy bg-slate-900/10→#FFF, muted text weights 700 (globals.css :394-417).
// ============================================================================

import React, { useEffect, useState } from 'react';
import { Alert, Image, Modal, Platform, Pressable, Share, StyleSheet, View, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { COUNTRIES, xpForLevel } from '@/lib/game-config';
import { chipShort } from '@/lib/format-chips';
import { monoFamily } from '@/lib/fonts';
import { storage } from '@/lib/storage';
import {
  theme,
  Loading,
  toast,
  useStyles,
  getThemeMode,
  GlowBlob,
} from '@/components/ui';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import {
  CopyIcon,
  Edit2Icon,
  UserCircleIcon,
  LinkIcon,
  CalendarIcon,
  TimerIcon,
  XIcon,
  TargetIcon,
  HistoryIcon,
  LogOutIcon,
  Share2Icon,
  LandmarkIcon,
  TicketIcon,
  SkullIcon,
  TrophyIcon,
  AwardIcon,
  ShieldCheckIcon,
  RefreshCwIcon,
  Gamepad2Icon,
  InfoIcon,
  UsersIcon,
  UserPlusIcon,
  UserMinusIcon,
  CrosshairIcon,
  SparklesIcon,
  ShieldIcon,
  CompassIcon,
  SwordsIcon,
} from '@/lib/icons';
import { EmailVerificationBanner } from './profile/EmailVerificationBanner';
import { GuestUpgradeBanner } from './profile/GuestUpgradeBanner';
import { IdentityEditor } from './profile/IdentityEditor';
import { SecuritySection } from './profile/SecuritySection';
import { DeleteAccountSection } from './profile/DeleteAccountSection';
import { TournamentGuardrailsSection } from './profile/TournamentGuardrailsSection';
import { MilestonesSection } from './profile/MilestonesSection';
import { MatchHistorySection } from './profile/MatchHistorySection';
import { ReferralSection } from './profile/ReferralSection';
import { SocialCountsSection } from './profile/SocialCountsSection';

interface TournamentStats {
  matchesPlayed: number;
  matchesMax: number;
}

type ProfileTab = 'stats' | 'history';

// Section 2 sub-tabs (web player-profile.tsx :1177-1180). The active tab
// persists to storage key `va_profile_tab` (web localStorage parity).
const PROFILE_TAB_KEY = 'va_profile_tab';
const PROFILE_TABS: ReadonlyArray<{ id: ProfileTab; label: string }> = [
  { id: 'stats', label: 'Records & Statistics' },
  { id: 'history', label: 'Transaction History Ledger' },
];

/** Tiny relative-time formatter — web date-utils.ts timeAgo parity. */
function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'just now'; // web :46
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

/** One stat card — web stat-card.tsx StatCard mobile layout (p-2 r14). */
function ProfileStatCard({
  label,
  subLabel,
  value,
  tone,
  icon,
}: {
  label: string;
  subLabel?: string;
  value: string;
  tone?: string;
  icon?: React.ReactNode;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.statCard}>
      <View style={styles.statCardLabelRow}>
        <Text style={styles.statCardLabel} numberOfLines={1}>
          {label}
        </Text>
        {icon}
      </View>
      <View style={styles.statCardBottom}>
        <Text style={[styles.statCardValue, tone ? { color: tone } : null]} numberOfLines={1}>
          {value}
        </Text>
        {subLabel ? (
          <Text style={styles.statCardSub}>{subLabel}</Text>
        ) : null}
      </View>
    </View>
  );
}

export function ProfilePanel() {
  const styles = useStyles(makeStyles);
  const { player, refresh, logout } = useAuth();

  // Identity editor (full web port — handle, region, avatar, social verify)
  const [editingIdentity, setEditingIdentity] = useState(false);

  // Section 2 sub-tab (spec: default 'stats', persisted to va_profile_tab)
  const [activeTab, setActiveTab] = useState<ProfileTab>('stats');

  // Global rank (web header: "Global Standing")
  const [globalRank, setGlobalRank] = useState<string | null>(null);

  // Avatar lightbox (web :2032-2049 — tap the avatar box → enlarged view)
  const [showAvatarLightbox, setShowAvatarLightbox] = useState(false);

  // Copy feedback (web copyToClipboard → setCopiedTag/setCopiedReferral)
  const [copiedTag, setCopiedTag] = useState(false);
  const [copiedReferral, setCopiedReferral] = useState(false);

  // Generate Profile Card modal
  const [showProfileCard, setShowProfileCard] = useState(false);
  const [profileCardCopied, setProfileCardCopied] = useState(false);

  // Logout confirm (web AlertDialog :1139-1168)
  const [loggingOut, setLoggingOut] = useState(false);

  // Championship stat card — GET /api/player/tournament-stats
  const [tournamentStats, setTournamentStats] = useState<TournamentStats | null>(null);

  // Restore the persisted sub-tab on mount (web :312 — localStorage read).
  useEffect(() => {
    const saved = storage.getItem(PROFILE_TAB_KEY);
    if (saved === 'stats' || saved === 'history') setActiveTab(saved);
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiJson<TournamentStats>('/api/player/tournament-stats')
      .then((d) => {
        if (!cancelled) setTournamentStats(d);
      })
      .catch(() => {
        // silently fall back to defaults (web parity)
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiJson<{ globalRank: number | null }>('/api/leaderboard/my-rank?type=chips')
      .then((d) => {
        if (!cancelled && d.globalRank != null) setGlobalRank(`#${d.globalRank}`);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [player?.userTag]);

  const startEdit = () => {
    haptic('tickOn');
    playSfx('click');
    setEditingIdentity(true);
  };

  // Sub-tab switch (web :1187-1190 — setActiveTab + persist + scroll top).
  const switchTab = (tab: ProfileTab) => {
    haptic('tickOn');
    playSfx('click');
    setActiveTab(tab);
    storage.setItem(PROFILE_TAB_KEY, tab);
  };

  // Web copyToClipboard helper (:copy tag / referral)
  const copyText = async (text: string, mark: (v: boolean) => void) => {
    try {
      await Clipboard.setStringAsync(text);
      mark(true);
      setTimeout(() => mark(false), 1600);
    } catch {
      /* clipboard unavailable */
    }
  };

  // Web handleProfileCardShare (:824-843) — native Share sheet.
  const shareProfileCard = async () => {
    if (!player) return;
    const country = COUNTRIES.find((c) => c.code === player.country);
    try {
      await Share.share({
        message:
          `NaagMoney — ${player.name}'s Profile Card\n` +
          `${country?.flag ?? ''} ${country?.name ?? player.country ?? 'US'} · Lvl ${player.level} · #${player.userTag}\n` +
          `Banked ${chipShort(player.bankedChips)} · Kills ${player.lifetimeKills} · Extracts ${player.lifetimeExtracts} · Deaths ${player.lifetimeDeaths}\n` +
          `Best Streak ${player.bestStreak} · Biggest Extract ${chipShort(player.biggestExtract)} · Earned ${chipShort(player.totalEarned)}`,
      });
    } catch {
      /* user cancelled */
    }
  };

  // Web handleProfileCardCopy (:845-860) — clipboard copy of the same stats.
  const copyProfileCardStats = () => {
    if (!player) return;
    const text =
      `NaagMoney — ${player.name} · Lvl ${player.level} · #${player.userTag} · Banked ${chipShort(player.bankedChips)} · Kills ${player.lifetimeKills} · Extracts ${player.lifetimeExtracts}`;
    void copyText(text, setProfileCardCopied);
    toast.success('Copied');
  };

  // Logout — web AlertDialog port (:1139-1168).
  const doLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await logout();
    } catch {
      /* AuthProvider surfaces its own errors */
    } finally {
      setLoggingOut(false);
    }
  };

  const confirmLogout = () => {
    haptic('tickOn');
    playSfx('click');
    // Web AlertDialog copy (player-profile.tsx:1153-1156).
    const copy = 'Are you sure you want to sign out? You can sign back in at any time.';
    if (Platform.OS === 'web') {
      if (window.confirm(copy)) void doLogout();
      return;
    }
    Alert.alert('Sign Out', copy, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: () => void doLogout() },
    ]);
  };

  if (!player) return <Loading label="LOADING PROFILE…" />;

  const country = COUNTRIES.find((c) => c.code === player.country);

  // XP progress — within-level semantics, mirrors the web header/page.tsx.
  const xpThisLevel = xpForLevel(player.level);
  const xpNeeded = Math.max(1, xpForLevel(player.level + 1) - xpThisLevel);
  const xpIntoLevel = Math.max(0, player.xp - xpThisLevel);
  const xpPercent = Math.min(100, Math.floor((xpIntoLevel / xpNeeded) * 100));

  // Lifetime-record derived cards (web stats grid)
  const deathsCount = player.lifetimeDeaths || 0;
  const killsCount = player.lifetimeKills || 0;
  const kdRatio =
    deathsCount > 0 ? (killsCount / deathsCount).toFixed(2) : killsCount > 0 ? 'Perfect' : '0.00';
  const totalRuns = (player.lifetimeExtracts || 0) + deathsCount;
  const extractRate =
    totalRuns > 0 ? `${Math.floor(((player.lifetimeExtracts || 0) / totalRuns) * 100)}%` : '0%';

  // Account meta (web header rows) — createdAt/lastSeenAt arrive via /api/auth/me
  const createdAtStr = typeof player.createdAt === 'string' ? player.createdAt : null;
  const lastSeenStr = typeof player.lastSeenAt === 'string' ? player.lastSeenAt : null;
  const createdAtFormatted = createdAtStr
    ? new Date(createdAtStr).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })
    : null;
  const accountAgeDays = createdAtStr
    ? Math.floor((Date.now() - new Date(createdAtStr).getTime()) / 86_400_000)
    : null;
  const emailVerified = player.emailVerified === true;
  const adFreeUntilStr: string | null = player.adFreeUntil;
  const adFreeActive = adFreeUntilStr !== null && new Date(adFreeUntilStr).getTime() > Date.now();

  return (
    <View style={styles.rootPanel}>
      {/* web :928-929 — corner glow blobs. The web blurs them (blur-3xl, 64px
          spread); RN has no blur, so web preview renders radial-gradient fades
          (320px = 192 core + 64px blur spread each side) and native keeps the
          faint solid circle from the shared GlowBlob primitive. */}
      {Platform.OS === 'web' ? (
        <>
          <View pointerEvents="none" style={styles.glowTR} />
          <View pointerEvents="none" style={styles.glowBL} />
        </>
      ) : (
        <>
          <GlowBlob color="rgba(212,175,55,0.1)" size={192} style={{ top: 0, right: 0 }} />
          <GlowBlob color="rgba(16,185,129,0.05)" size={192} style={{ bottom: 0, left: 0 }} />
        </>
      )}

      {/* ── HEADER (web :932-1170) ── */}
      <View style={styles.headerBlock}>
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {/* Avatar (web :934-968) — 48×48 r16 gold→bronze, Lvl badge -4px
                (badge OVERFLOWS the box on the web, so the clipping gradient
                box is nested inside a non-clipping 48×48 anchor) */}
            <Pressable
              onPress={() => {
                haptic('tickOn');
                setShowAvatarLightbox(true);
              }}
              style={styles.avatarBox}
              accessibilityLabel="View profile picture"
            >
              <View style={styles.avatarClip}>
                <LinearGradient
                  colors={[theme.gold, theme.bronze]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.avatarGradient}
                >
                  {player.avatar && (player.avatar.startsWith('data:') || player.avatar.startsWith('http')) ? (
                    <Image source={{ uri: player.avatar }} style={styles.avatarImg} resizeMode="cover" />
                  ) : (
                    <Text style={styles.avatarEmoji}>{player.avatar || '🐍'}</Text>
                  )}
                </LinearGradient>
              </View>
              <View style={styles.levelBadge} pointerEvents="none">
                <Text style={styles.levelBadgeText}>Lvl {player.level}</Text>
              </View>
            </Pressable>
            <View style={{ flex: 1, minWidth: 0 }}>
              {/* Name row (web :966-1005): h2 (name+badge+country) wraps, then
                  the Generate Profile Card pill lands on the next line */}
              <View style={styles.nameRow}>
                <View style={styles.nameH2}>
                  <Text style={styles.name} numberOfLines={1}>
                    {player.name}
                  </Text>
                  {player.clanTag ? (
                    <View style={styles.clanBadge}>
                      <Text style={styles.clanBadgeText}>
                        [{player.clanTag}]{player.clanRank ? ` ${player.clanRank}` : ''}
                      </Text>
                    </View>
                  ) : (
                    <View style={styles.noClanBadge}>
                      <Text style={styles.noClanBadgeText}>No Clan</Text>
                    </View>
                  )}
                  {/* web :979-981 — country inline in the h2, ONE space */}
                  <Text style={styles.countryText} numberOfLines={1}>
                    {country ? `${country.flag} ${country.name}` : ''}
                  </Text>
                </View>
                {/* Header actions (web :984-1004) */}
                {player.email ? (
                  <Pressable
                    onPress={startEdit}
                    style={styles.editBtn}
                    accessibilityLabel="Edit identity"
                  >
                    <Edit2Icon size={16} color={theme.slate400} />
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => {
                    haptic('tickOn');
                    playSfx('click');
                    setShowProfileCard(true);
                  }}
                  style={({ pressed }) => [styles.cardBtn, pressed && { opacity: 0.8 }]}
                >
                  <UserCircleIcon size={12} color={theme.primary} />
                  <Text style={styles.cardBtnText}>Generate Profile Card</Text>
                </Pressable>
              </View>
              {/* Ledger Tag + Global Standing (web :1006-1035) — mt-1 (4px) */}
              <View style={styles.ledgerRow}>
                <Text style={styles.metaText}>
                  Ledger Tag:{' '}
                  <Text style={styles.ledgerTag}>#{player.userTag || 'STRK-8291'}</Text>
                </Text>
                <Pressable
                  onPress={() => void copyText(`#${player.userTag || 'STRK-8291'}`, setCopiedTag)}
                  accessibilityLabel="Copy user tag"
                >
                  <CopyIcon size={14} color={copiedTag ? theme.goldBright : theme.slate500} />
                </Pressable>
                <Text style={styles.metaText}>•</Text>
                <Text style={styles.metaText}>
                  Global Standing:{' '}
                  <Text style={styles.metaRank}>{globalRank ? `Rank ${globalRank.replace('#', '')}` : '…'}</Text>
                </Text>
              </View>
              {/* Referral code chip — registered only (web :1038-1063) */}
              {player.email && player.referralCode ? (
                <View style={styles.referralRow}>
                  <LinkIcon size={12} color={theme.emerald400} />
                  <Text style={styles.metaText}>
                    Referral: <Text style={styles.referralCode}>{player.referralCode}</Text>
                  </Text>
                  <Pressable
                    onPress={() => void copyText(player.referralCode!, setCopiedReferral)}
                    accessibilityLabel="Copy referral code"
                  >
                    <CopyIcon size={12} color={copiedReferral ? theme.emerald400 : theme.slate500} />
                  </Pressable>
                </View>
              ) : null}
              {/* Account age + last seen (web :1066-1076) — mt-1.5 gap-3 */}
              {createdAtFormatted ? (
                <View style={styles.metaRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <CalendarIcon size={12} color={theme.slate500} />
                    <Text style={styles.metaMutedText}>Member since {createdAtFormatted}</Text>
                  </View>
                  <Text style={styles.metaMutedText}>•</Text>
                  {lastSeenStr ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <TimerIcon size={12} color={theme.slate500} />
                      <Text style={styles.metaMutedText}>Last active: {timeAgo(lastSeenStr)}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              {/* Social chips (web :1079-1114) — always-mounted spacer (mt-2),
                  so the header gap matches the web even with no socials */}
              <View style={styles.socialRow}>
                {player.instagram ? (
                  <View style={styles.socialChipInstagram}>
                    <Text style={[styles.socialChipText, { color: theme.pink400 }]}>📸 {player.instagram}</Text>
                  </View>
                ) : null}
                {player.youtube ? (
                  <View style={styles.socialChipYoutube}>
                    <Text style={[styles.socialChipText, { color: theme.red400 }]}>🎥 YouTube</Text>
                  </View>
                ) : null}
                {player.twitch ? (
                  <View style={styles.socialChipTwitch}>
                    <Text style={[styles.socialChipText, { color: theme.bronze }]}>📱 Twitch</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </View>
          {/* Right column (web :1118-1169) — level card + sign out, gap-3 */}
          <View style={{ gap: 12 }}>
            {typeof player.xp === 'number' ? (
              <View style={styles.levelCard}>
                <View style={styles.levelLabelRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <SparklesIcon size={14} color={theme.gold} />
                    <Text style={styles.levelProgressLabel}>Level Progress</Text>
                  </View>
                  <Text style={styles.xpText}>
                    {xpIntoLevel.toLocaleString()} / {xpNeeded.toLocaleString()} XP
                  </Text>
                </View>
                <View style={styles.xpTrack}>
                  {/* web :1132 — bg-gradient-to-r from-gold to-bronze */}
                  <LinearGradient
                    colors={[theme.gold, theme.bronze]}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                    style={[styles.xpFill, { width: `${xpPercent}%` }]}
                  />
                </View>
              </View>
            ) : null}
            {/* Logout — web :1139-1168 AlertDialog trigger (h-[40px] r14) */}
            <Pressable
              onPress={confirmLogout}
              disabled={loggingOut}
              style={({ pressed }) => [styles.logoutBtn, pressed && styles.pressDim, loggingOut && { opacity: 0.5 }]}
              accessibilityLabel="Sign Out"
            >
              <LogOutIcon size={14} color={theme.red400} />
              <Text style={styles.logoutText}>Sign Out</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* ── TAB NAV (web :1175-1202) ── */}
      <View style={styles.tabNav}>
        {PROFILE_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              onPress={() => switchTab(tab.id)}
              style={({ pressed }) => [
                styles.tabBtn,
                active && styles.tabBtnActive,
                pressed && styles.pressDim,
              ]}
              accessibilityLabel={tab.label}
              accessibilityState={{ selected: active }}
            >
              {tab.id === 'stats' ? (
                <TargetIcon size={12} color={active ? theme.primary : theme.slate400} />
              ) : (
                <HistoryIcon size={12} color={active ? theme.primary : theme.slate400} />
              )}
              <Text style={[styles.tabBtnText, active && styles.tabBtnTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Avatar lightbox (web :2032-2049) */}
      <Modal visible={showAvatarLightbox} transparent animationType="fade" onRequestClose={() => setShowAvatarLightbox(false)}>
        <Pressable style={styles.lightboxBackdrop} onPress={() => setShowAvatarLightbox(false)}>
          <View style={styles.lightboxCard}>
            <Pressable
              style={styles.lightboxClose}
              onPress={() => setShowAvatarLightbox(false)}
              accessibilityLabel="Close profile picture"
            >
              <XIcon size={14} color={theme.slate400} />
            </Pressable>
            <View style={styles.lightboxAvatar}>
              {player.avatar && (player.avatar.startsWith('data:') || player.avatar.startsWith('http')) ? (
                <Image source={{ uri: player.avatar }} style={styles.avatarImg} resizeMode="cover" />
              ) : (
                <Text style={{ fontSize: 44 }}>{player.avatar || '🐍'}</Text>
              )}
            </View>
            <Text style={styles.lightboxMeta}>
              {player.name} · Lvl {player.level} · #{player.userTag}
            </Text>
          </View>
        </Pressable>
      </Modal>

      {/* Profile Card modal (web :1938-1983) */}
      <Modal visible={showProfileCard} transparent animationType="fade" onRequestClose={() => setShowProfileCard(false)}>
        <View style={styles.lightboxBackdrop}>
          <View style={[styles.lightboxCard, { width: '86%', maxWidth: 340, alignSelf: 'center' }]}>
            <Pressable
              style={styles.lightboxClose}
              onPress={() => setShowProfileCard(false)}
              accessibilityLabel="Close profile card"
            >
              <XIcon size={14} color={theme.slate400} />
            </Pressable>
            <Text style={styles.cardModalTitle}>Your Profile Card</Text>
            <Text style={styles.cardModalSub}>
              Share on Instagram, WhatsApp, Twitter, or anywhere to flex your stats!
            </Text>
            <Text style={styles.cardBrand}>NAAGMONEY</Text>
            <Text style={styles.cardName}>{player.name}</Text>
            <Text style={styles.cardMeta}>
              {country?.flag ? `${country.flag} ` : ''}{country?.name ?? player.country ?? 'US'} · Lvl {player.level} · #{player.userTag}
            </Text>
            <View style={styles.cardGrid}>
              <View style={styles.cardCell}>
                <Text style={styles.cardEmoji}>💰</Text>
                <Text style={[styles.cardValue, { color: theme.goldBright }]}>{chipShort(player.bankedChips)}</Text>
                <Text style={styles.cardLabel}>BANKED</Text>
              </View>
              <View style={styles.cardCell}>
                <Text style={styles.cardEmoji}>💀</Text>
                <Text style={[styles.cardValue, { color: theme.amber400 }]}>{player.lifetimeKills.toLocaleString()}</Text>
                <Text style={styles.cardLabel}>ELIMINATIONS</Text>
              </View>
              <View style={styles.cardCell}>
                <Text style={styles.cardEmoji}>✅</Text>
                <Text style={[styles.cardValue, { color: theme.emerald400 }]}>{player.lifetimeExtracts.toLocaleString()}</Text>
                <Text style={styles.cardLabel}>EXTRACTIONS</Text>
              </View>
              <View style={styles.cardCell}>
                <Text style={styles.cardEmoji}>☠️</Text>
                <Text style={[styles.cardValue, { color: theme.red400 }]}>{player.lifetimeDeaths.toLocaleString()}</Text>
                <Text style={styles.cardLabel}>DEATHS</Text>
              </View>
              <View style={styles.cardCell}>
                <Text style={styles.cardEmoji}>🔥</Text>
                <Text style={[styles.cardValue, { color: theme.orange400 }]}>{player.bestStreak}</Text>
                <Text style={styles.cardLabel}>BEST STREAK</Text>
              </View>
              <View style={styles.cardCell}>
                <Text style={styles.cardEmoji}>🏆</Text>
                <Text style={[styles.cardValue, { color: theme.goldBright }]}>{chipShort(player.biggestExtract)}</Text>
                <Text style={styles.cardLabel}>BIGGEST EXTRACT</Text>
              </View>
              <View style={styles.cardCell}>
                <Text style={styles.cardEmoji}>📈</Text>
                <Text style={[styles.cardValue, { color: theme.emerald400 }]}>{chipShort(player.totalEarned)}</Text>
                <Text style={styles.cardLabel}>TOTAL EARNED</Text>
              </View>
              <View style={styles.cardCell}>
                <Text style={styles.cardEmoji}>📉</Text>
                <Text style={[styles.cardValue, { color: theme.red400 }]}>{chipShort(player.totalLost)}</Text>
                <Text style={styles.cardLabel}>TOTAL LOST</Text>
              </View>
            </View>
            {/* web :1956 — grid grid-cols-3 gap-2: Share / Download / Copy PNG */}
            <View style={styles.modalActions}>
              <Pressable
                style={({ pressed }) => [styles.modalActionBtn, styles.shareAction, pressed && styles.pressDim]}
                onPress={() => void shareProfileCard()}
                accessibilityLabel="Share profile card"
              >
                <Share2Icon size={13} color="#FFFFFF" />
                <Text style={styles.modalActionText}>Share</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.modalActionBtn, styles.downloadAction, pressed && styles.pressDim]}
                onPress={copyProfileCardStats}
                accessibilityLabel="Download profile card"
              >
                <Text style={styles.modalActionText}>Download</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.modalActionBtn,
                  profileCardCopied ? styles.copyActionDone : styles.copyAction,
                  pressed && styles.pressDim,
                ]}
                onPress={copyProfileCardStats}
                accessibilityLabel="Copy profile card stats"
              >
                <Text style={profileCardCopied ? styles.modalActionTextDone : styles.modalActionText}>
                  {profileCardCopied ? 'Copied!' : 'Copy'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── STATS TAB (web :1205-1685, space-y-6 = 24px) ── */}
      {activeTab === 'stats' ? (
        <View style={{ gap: 24 }}>
          {/* Guest upgrade banner — web stats-tab priority slot (guests only) */}
          {!player.email ? <GuestUpgradeBanner refresh={refresh} /> : null}

          {/* Email verification banner — registered users with unverified email */}
          {player.email && !emailVerified ? (
            <EmailVerificationBanner refresh={refresh} />
          ) : null}

          {/* Identity editor — web renders it inside the stats tab when editing */}
          {player.email && editingIdentity ? (
            <IdentityEditor player={player} refresh={refresh} onClose={() => setEditingIdentity(false)} />
          ) : null}

          {/* Compact Profile Pic — registered only (web :1254-1276) */}
          {player.email ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                <Pressable
                  onPress={() => {
                    haptic('tickOn');
                    setShowAvatarLightbox(true);
                  }}
                  style={styles.profilePicBox}
                  accessibilityLabel="Enlarge profile picture"
                >
                  <LinearGradient
                    colors={[theme.gold, theme.bronze]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.avatarGradientSmall}
                  >
                    {player.avatar && (player.avatar.startsWith('data:') || player.avatar.startsWith('http')) ? (
                      <Image source={{ uri: player.avatar }} style={styles.avatarImg} resizeMode="cover" />
                    ) : (
                      <Text style={styles.avatarEmojiSmall}>{player.avatar || '🐍'}</Text>
                    )}
                  </LinearGradient>
                </Pressable>
                <Text style={styles.profilePicLabel}>Profile Pic</Text>
              </View>
            </View>
          ) : null}

          {/* Lifetime stats — web :1279 grid-cols-2 gap-2.5, 13 cards in order */}
          <View style={styles.statGrid}>
            <ProfileStatCard
              label="Banked Wallet"
              subLabel="Deposited Chips"
              value={`${player.bankedChips.toLocaleString()} c`}
              tone={theme.emerald400}
              icon={<LandmarkIcon size={16} color={theme.emerald400} />}
            />
            <ProfileStatCard
              label="Virtual Tickets"
              subLabel="Free Jade Corridor Entries"
              value={String(player.tickets ?? 0)}
              tone={theme.reward}
              icon={<TicketIcon size={16} color={theme.reward} />}
            />
            {/* web :1294 — the No Ads card only renders while the pass is active */}
            {adFreeActive && adFreeUntilStr ? (
              <ProfileStatCard
                label="No Ads"
                subLabel={`Ad-Free Pass · until ${new Date(adFreeUntilStr).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}`}
                value="ACTIVE"
                tone={theme.emerald400}
                icon={<ShieldCheckIcon size={16} color={theme.emerald400} />}
              />
            ) : null}
            <ProfileStatCard
              label="Total Kills"
              subLabel="Real-Player Eliminations"
              value={String(killsCount)}
              icon={<SkullIcon size={16} color={theme.rose400} />}
            />
            <ProfileStatCard
              label="K/D Ratio"
              subLabel="Kill / Death Index"
              value={kdRatio}
              tone={theme.amber400}
              icon={<TargetIcon size={16} color={theme.amber400} />}
            />
            <ProfileStatCard
              label="Extraction Rate"
              subLabel="Successful Handshakes"
              value={extractRate}
              tone={theme.info}
              icon={<CompassIcon size={16} color={theme.info} />}
            />
            <ProfileStatCard
              label="Survival Streak"
              subLabel="Consecutive Extractions"
              value={String(player.bestStreak)}
              tone={theme.yellow500}
              icon={<TrophyIcon size={16} color={theme.yellow500} />}
            />
            <ProfileStatCard
              label="Record Extraction"
              subLabel="Max Retained in One Run"
              value={player.biggestExtract.toLocaleString()}
              tone={theme.gold}
              icon={<AwardIcon size={16} color={theme.gold} />}
            />
            <ProfileStatCard
              label="Lifetime Retained"
              subLabel="Cumulative Chip Profit"
              value={player.totalEarned.toLocaleString()}
              tone="#2DD4BF"
              icon={<LandmarkIcon size={16} color="#2DD4BF" />}
            />
            <ProfileStatCard
              label="Total Forfeited"
              subLabel="Forfeited in Crash Events"
              value={player.totalLost.toLocaleString()}
              tone={theme.red400}
              icon={<RefreshCwIcon size={16} color={theme.red400} />}
            />
            <ProfileStatCard
              label="Total Matches"
              subLabel="All Arena Runs"
              value={String(totalRuns)}
              tone={theme.info}
              icon={<Gamepad2Icon size={16} color={theme.info} />}
            />
            {/* web :1359-1365 — value = bare count, sub-label = "X / Y this year" */}
            <ProfileStatCard
              label="Championship"
              subLabel={`${tournamentStats?.matchesPlayed ?? 0} / ${tournamentStats?.matchesMax ?? 10000} this year`}
              value={String(tournamentStats?.matchesPlayed ?? 0)}
              tone={theme.goldBright}
              icon={<TrophyIcon size={16} color={theme.gold} />}
            />
            {accountAgeDays !== null ? (
              <ProfileStatCard
                label="Account Age"
                subLabel="Days Since Join"
                value={String(accountAgeDays)}
                tone={theme.emerald300}
                icon={<CalendarIcon size={16} color={theme.emerald400} />}
              />
            ) : null}
            {/* Social stat cards — registered only (web :1374-1405) */}
            {player.email ? <SocialCountsSection /> : null}
          </View>

          {/* Referral Program — registered only (web :1409-1547, above milestones) */}
          {player.email ? <ReferralSection refresh={refresh} /> : null}

          {/* Chip milestones — collapsible (web :1550-1656) */}
          <MilestonesSection bankedChips={player.bankedChips} />

          {/* Tournament guardrails — GET /api/player/tournament-stats */}
          <TournamentGuardrailsSection />

          {/* Security settings — registered only (web security.tsx returns null for guests) */}
          {player.email ? <SecuritySection player={player} /> : null}

          {/* Danger zone — DELETE /api/player with confirm dialog */}
          <DeleteAccountSection onDeleted={logout} />

          {/* Identity Change Policy Banner (web :1674-1682) — p-2 r14 flex */}
          <View style={styles.policyBanner}>
            <ShieldIcon size={20} color={theme.info} />
            <View style={{ flex: 1 }}>
              <Text style={styles.policyTitle}>IDENTITY LOCK POLICY</Text>
              <Text style={styles.policyBody}>
                Your <Text style={styles.policyStrong}>Challenger Handle</Text> can only be changed once
                every <Text style={styles.policyAmber}>30 days</Text> and your{' '}
                <Text style={styles.policyStrong}>Faction Region</Text> once every{' '}
                <Text style={styles.policyAmber}>7 days</Text>. This protects leaderboard integrity and
                prevents identity confusion. Your permanent Ledger Tag never changes.
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      {/* ── HISTORY TAB (web :1688-1936, space-y-3 = 12px) ── */}
      {activeTab === 'history' ? (
        <View style={{ gap: 12 }}>
          <MatchHistorySection bankedChips={player.bankedChips} />
        </View>
      ) : null}
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';

  // Web light-mode pairs (globals.css html.light overrides):
  const slate900Border = light ? '#FDE68A' : '#0F172A'; // border-slate-900
  const slate800Border = light ? '#FDE68A' : '#1E293B'; // border-slate-800
  const rootBg = light ? '#FEF8EE' : 'rgba(2,6,23,0.6)'; // bg-slate-950/60
  const card950Bg = light ? '#FEF8EE' : 'rgba(2,6,23,0.4)'; // bg-slate-950/40
  const card900Bg = light ? '#FFFFFF' : 'rgba(15,23,42,0.6)'; // bg-slate-900/60
  const slate800Bg = light ? '#F8FAFC' : 'rgba(30,41,59,0.6)'; // bg-slate-800/60
  const slate700Border = light ? '#FDE68A' : 'rgba(51,65,85,0.5)'; // border-slate-700/50
  const trackBg = light ? '#E2E8F0' : '#020617'; // rounded-full bg-slate-950
  const trackBorder = light ? '#CBD5E1' : '#1E293B';
  const redBg = light ? '#FEF2F2' : 'rgba(69,10,10,0.2)'; // bg-red-950/20
  const redBorder = light ? '#FCA5A5' : 'rgba(239,68,68,0.2)'; // border-red-500/20
  const policyBg = light ? '#FFFFFF' : 'rgba(15,23,42,0.1)'; // bg-slate-900/10
  // muted-text weights: light globals.css bumps text-slate-400/500 → 700
  const mutedWeight = light ? '700' : '400';

  return StyleSheet.create({
  // web :926 root — bg-slate-950/60 border-slate-900 rounded-2xl p-2.5,
  // full-bleed (HomeScreen renders profile with panelContentFullBleed)
  rootPanel: {
    backgroundColor: rootBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: slate900Border,
    padding: 10,
    overflow: 'hidden',
  },
  // web :932 — border-b border-slate-900 pb-2.5 mb-2.5
  headerBlock: {
    borderBottomWidth: 1,
    borderBottomColor: slate900Border,
    paddingBottom: 10,
    marginBottom: 10,
  },
  // web :936 — w-12 h-12 rounded-2xl border-gold-dark/30 (48×48 anchor; the
  // clipping rounded box is avatarClip so the -4px badge can overflow)
  avatarBox: {
    width: 48,
    height: 48,
    alignSelf: 'flex-start',
  },
  avatarClip: {
    width: 48,
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(154,123,46,0.3)',
    overflow: 'hidden',
  },
  avatarGradient: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  avatarGradientSmall: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  avatarImg: { width: '100%', height: '100%' },
  avatarEmoji: { fontSize: 20, lineHeight: 28 }, // web text-xl
  avatarEmojiSmall: { fontSize: 20, lineHeight: 28 },
  // web :960 — -bottom-1 -right-1 bg-slate-950 border-slate-800 px-1.5 py-0.5
  // rounded text-[11px] font-mono font-bold text-gold (h = 2+16.5+2+2 = 22.5)
  levelBadge: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    backgroundColor: light ? '#FEF8EE' : '#020617',
    borderWidth: 1,
    borderColor: slate800Border,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  levelBadgeText: {
    color: theme.gold,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // web :967 — flex items-center gap-2 flex-wrap
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  // web :968 h2 — flex items-center gap-1.5 flex-wrap tracking-tight
  nameH2: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  // web :968 — text-base font-bold text-white tracking-tight (lh 24)
  name: { color: theme.foreground, fontSize: 16, lineHeight: 24, fontWeight: '700', letterSpacing: -0.4 },
  // web :975 Badge — bg-slate-800/60 border-slate-700/50 rounded-md px-2 py-0.5
  // text-[11px] font-mono font-medium (h = 2+16.5+2+2 = 22.5)
  noClanBadge: {
    backgroundColor: slate800Bg,
    borderWidth: 1,
    borderColor: slate700Border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  noClanBadgeText: {
    color: theme.slate500,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: light ? '700' : '500',
    fontFamily: monoFamily(light ? '700' : '500'),
  },
  clanBadge: {
    backgroundColor: 'rgba(212,175,55,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  clanBadgeText: {
    color: theme.goldBright,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // web :979 — text-[11px] text-slate-400 font-mono font-bold (inline in h2)
  countryText: {
    color: theme.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    letterSpacing: -0.4,
  },
  editBtn: { padding: 4 },
  // web :1000 — px-2 py-0.5 rounded-lg bg-primary/10 border-primary/30
  // text-[11px] font-bold (r10, h = 2+16.5+2+2 = 22.5)
  cardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: 'rgba(212,175,55,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.3)',
  },
  cardBtnText: { color: theme.primary, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  // web :1144 — px-2.5 py-1.5 bg-red-950/20 border-red-500/20 rounded-xl
  // text-[11px] font-bold h-[40px] gap-1.5
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: 14,
    backgroundColor: redBg,
    borderWidth: 1,
    borderColor: redBorder,
  },
  logoutText: { color: theme.red400, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  ledgerTag: {
    color: theme.slate300,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    fontSize: 11,
    lineHeight: 16.5,
  },
  // web :1006 — text-[11px] text-slate-400 mt-1 gap-1.5. letterSpacing -0.1
  // (DARK ONLY) compensates the Geist TTF metrics (~2px wider than the web's
  // woff2 over this row) so the "Ledger Tag … Global Standing" line fits
  // 310px exactly like the live site. In LIGHT the prefix turns bold and the
  // web row OVERFLOWS + wraps after "•" — so light keeps letterSpacing 0 to
  // reproduce that wrap.
  ledgerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4, flexWrap: 'wrap' },
  metaText: { color: theme.slate400, fontSize: 11, lineHeight: 16.5, fontWeight: mutedWeight as '400' | '700', letterSpacing: light ? 0 : -0.1 },
  metaRank: { color: theme.amber400, fontWeight: '700', fontFamily: monoFamily('700'), fontSize: 11, lineHeight: 16.5, letterSpacing: light ? 0 : -0.1 },
  referralRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  referralCode: { color: theme.emerald400, fontWeight: '700', fontFamily: monoFamily('700'), fontSize: 11, lineHeight: 16.5 },
  // web :1066 — gap-3 mt-1.5 text-[11px] text-slate-500. The web row wraps
  // with 12px COLUMN gap only (row pitch stays 16.5 — no cross-line gap).
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 0,
    marginTop: 6,
    flexWrap: 'wrap',
  },
  metaMutedText: { color: theme.slate500, fontSize: 11, lineHeight: 16.5, fontWeight: mutedWeight as '400' | '700' },
  // web :1079 — mt-2 gap-1.5 (kept mounted so header rhythm matches the web)
  socialRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap', minHeight: 0 },
  socialChipInstagram: {
    backgroundColor: 'rgba(236,72,153,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(236,72,153,0.3)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  socialChipYoutube: {
    backgroundColor: 'rgba(239,68,68,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.3)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  socialChipTwitch: {
    backgroundColor: 'rgba(122,95,58,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(122,95,58,0.3)',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  socialChipText: { color: theme.foreground, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  // web :1120 level card — bg-slate-900/60 p-2 rounded-xl r14; single label row
  levelCard: {
    backgroundColor: card900Bg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: slate800Border,
    padding: 8,
    gap: 4,
  },
  // web :1121 — flex justify-between text-[11px] text-slate-400 mb-1
  levelLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  levelProgressLabel: {
    color: theme.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: mutedWeight as '400' | '700',
  },
  xpText: {
    color: theme.foreground,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // web :928 — absolute top-0 right-0 w-48 h-48 bg-gold/10 rounded-full
  // blur-3xl → 320px radial fade centred on the web blob's centre
  // (right -64 / top -64 = 192 box + 64px blur halo each side)
  glowTR: {
    position: 'absolute',
    top: -64,
    right: -64,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundImage: 'radial-gradient(circle, rgba(212,175,55,0.1) 0%, rgba(212,175,55,0.07) 34%, rgba(212,175,55,0) 66%)',
  } as ViewStyle,
  // web :929 — bottom-0 left-0 w-48 h-48 bg-emerald-500/5 blur-3xl
  glowBL: {
    position: 'absolute',
    bottom: -64,
    left: -64,
    width: 320,
    height: 320,
    borderRadius: 160,
    backgroundImage: 'radial-gradient(circle, rgba(16,185,129,0.05) 0%, rgba(16,185,129,0.035) 34%, rgba(16,185,129,0) 66%)',
  } as ViewStyle,
  // web :1130 — h-2 bg-slate-950 rounded-full border-slate-800 p-0.5
  xpTrack: {
    height: 8,
    backgroundColor: trackBg,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: trackBorder,
    padding: 2,
    overflow: 'hidden',
  },
  xpFill: { height: 2, borderRadius: 999 },
  // web :1175 — flex flex-wrap gap-1.5 border-b border-slate-900 pb-2 mb-2.5
  tabNav: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    borderBottomWidth: 1,
    borderBottomColor: slate900Border,
    paddingBottom: 8,
    marginBottom: 10,
  },
  // web :1191 — px-2.5 py-1 rounded-xl text-[11px] font-bold gap-1.5
  // (h = 4+16.5+4+2 = 26.5)
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  tabBtnActive: {
    backgroundColor: 'rgba(212,175,55,0.1)',
    borderColor: 'rgba(212,175,55,0.3)',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
    elevation: 4,
  },
  tabBtnText: { color: theme.slate400, fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  tabBtnTextActive: { color: theme.primary },
  pressDim: { opacity: 0.85 },
  // web :1259 — w-12 h-12 rounded-xl border-gold-dark/30 + label
  profilePicBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(154,123,46,0.3)',
    overflow: 'hidden',
    alignSelf: 'flex-start',
  },
  profilePicLabel: {
    color: theme.slate500,
    fontSize: 11,
    lineHeight: 16.5,
    fontFamily: monoFamily(light ? '700' : '400'),
    fontWeight: mutedWeight as '400' | '700',
  },
  // web :1279 — grid grid-cols-2 gap-2.5
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  // web stat-card.tsx :17 — bg-slate-950/40 border-slate-900 rounded-xl p-2
  // flex flex-col justify-between
  statCard: {
    flexGrow: 1,
    flexBasis: '47%',
    backgroundColor: card950Bg,
    borderWidth: 1,
    borderColor: slate900Border,
    borderRadius: 14,
    padding: 8,
    justifyContent: 'space-between',
  },
  // web :18 — flex items-center justify-between text-slate-400 mb-1
  statCardLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginBottom: 4,
  },
  // web :19 — text-[11px] text-slate-400
  statCardLabel: {
    color: theme.slate400,
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: mutedWeight as '400' | '700',
    flexShrink: 1,
  },
  statCardBottom: {},
  // web :24 — text-sm font-bold font-mono tracking-tight block (lh 20)
  statCardValue: {
    color: theme.foreground,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    letterSpacing: -0.35,
  },
  // web :28 — text-[11px] font-mono uppercase text-slate-500 tracking-wider.
  // Web line boxes here run on the parent's 16px strut (~24px/line), so RN
  // uses lineHeight 24 to reproduce identical wraps + card heights.
  statCardSub: {
    color: theme.slate500,
    fontSize: 11,
    lineHeight: 24,
    letterSpacing: 0.55,
    textTransform: 'uppercase',
    fontFamily: monoFamily(light ? '700' : '400'),
    fontWeight: mutedWeight as '400' | '700',
    alignSelf: 'flex-start',
  },
  // web :1674 — p-2 rounded-xl border-slate-900 bg-slate-900/10 flex gap-2
  policyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: slate900Border,
    backgroundColor: policyBg,
  },
  // web :1677 — font-bold text-slate-200 uppercase block mb-0.5 (lh 19.5)
  policyTitle: {
    color: theme.slate200,
    fontSize: 12,
    lineHeight: 19.5,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  // web :1676 — text-xs leading-relaxed text-slate-400 (12px / 19.5)
  policyBody: { color: theme.slate400, fontSize: 12, lineHeight: 19.5, fontWeight: mutedWeight as '400' | '700' },
  policyStrong: { color: theme.slate200, fontWeight: '700' },
  policyAmber: { color: theme.amber400, fontWeight: '700' },
  lightboxBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2,6,23,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  lightboxCard: {
    backgroundColor: theme.slate900,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    alignItems: 'center',
  },
  lightboxClose: {
    position: 'absolute',
    top: -10,
    right: -10,
    padding: 5,
    borderRadius: 8,
    backgroundColor: '#020617',
    borderWidth: 1,
    borderColor: theme.border,
  },
  lightboxAvatar: {
    width: 112,
    height: 112,
    borderRadius: 16,
    backgroundColor: theme.goldDark,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(154,123,46,0.3)',
    overflow: 'hidden',
  },
  lightboxMeta: { color: theme.slate400, fontSize: 11, marginTop: 8, fontFamily: monoFamily('400') },
  cardModalTitle: { color: theme.foreground, fontSize: 16, fontWeight: '700' },
  cardModalSub: { color: theme.slate400, fontSize: 11, marginTop: 2, marginBottom: 6 },
  cardBrand: { color: theme.goldBright, fontSize: 10, fontWeight: '900', letterSpacing: 4, marginTop: 4 },
  cardName: { color: theme.foreground, fontSize: 18, fontWeight: '800', marginTop: 2 },
  cardMeta: { color: theme.slate400, fontSize: 11, marginTop: 2, fontFamily: monoFamily('400') },
  cardGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
  },
  cardCell: {
    width: '30%',
    backgroundColor: '#020617',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    paddingVertical: 8,
    gap: 2,
  },
  cardEmoji: { fontSize: 15 },
  cardValue: { fontSize: 13, fontWeight: '700', fontFamily: monoFamily('700') },
  cardLabel: { color: theme.slate500, fontSize: 8, letterSpacing: 0.5 },
  modalActions: { flexDirection: 'row', gap: 8, marginTop: 12, alignSelf: 'stretch' },
  modalActionBtn: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  shareAction: { backgroundColor: '#059669' },
  downloadAction: { backgroundColor: '#7A5F3A' },
  copyAction: {
    backgroundColor: theme.border,
    borderWidth: 1,
    borderColor: theme.slate700,
  },
  copyActionDone: {
    backgroundColor: 'rgba(6,78,59,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.4)',
  },
  modalActionText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  modalActionTextDone: { color: theme.emerald300, fontSize: 12, fontWeight: '700' },
  });
}

export default ProfilePanel;
