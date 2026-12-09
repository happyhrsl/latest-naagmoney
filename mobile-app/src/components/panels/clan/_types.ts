// ============================================================================
// clan/_types.ts — shared interfaces, constants and date helpers for the
// Syndicates panel (native port of web panels/clan/_types.ts + date-utils).
// Every label / price / number here mirrors the web source of truth.
// ============================================================================

import { theme } from '@/components/ui';

// ─── Interfaces (identical shapes to web clan/_types.ts) ─────────────────────

export interface ClanInfo {
  tag: string;
  name: string;
  emblem: string;
  description: string;
  level: number;
  xp: number;
  totalDeposited: number;
  bankedChips: number;
  maxMembers: number;
  memberCount: number;
}

export interface ClanMember {
  userTag: string;
  name: string;
  country: string;
  level: number;
  bankedChips: number;
  clanRank: string | null;
  avatar: string | null;
  lastSeenAt: string;
}

export interface ChatMessage {
  id: string;
  senderTag: string;
  senderName: string;
  rank: string;
  message: string;
  createdAt: string;
}

export interface ActivityEntry {
  id: string;
  type: string;
  actorTag: string;
  actorName: string;
  detail: string | null;
  createdAt: string;
}

export interface ClanChallenge {
  id: string;
  type: string;
  title: string;
  description: string;
  target: number;
  progress: number;
  reward: number;
  claimed: boolean;
  claimedBy: string | null;
  weekStart: string;
}

export interface ClanStats {
  totalMembers: number;
  onlineCount: number;
  totalChips: number;
  avgLevel: number;
  totalKills: number;
  totalDeaths: number;
  totalExtracts: number;
  totalEarned: number;
  highestLevel: number;
  richestChips: number;
  bestStreak: number;
  kdRatio: string;
}

export interface ClanInviteRow {
  id: string;
  clanTag: string;
  clanName: string;
  clanEmblem: string;
  clanDescription: string;
  clanLevel: number;
  memberCount: number;
  maxMembers: number;
  invitedByTag: string;
  invitedByName: string;
  createdAt: string;
}

export interface JoinRequestIncomingRow {
  id: string;
  clanTag: string;
  userTag: string;
  name: string;
  country: string;
  level: number;
  bankedChips: number;
  createdAt: string;
}

export interface JoinRequestOutgoingRow {
  id: string;
  clanTag: string;
  clanName: string;
  createdAt: string;
}

export interface WarInfo {
  id: string;
  declarerTag: string;
  declarerName: string;
  targetTag: string;
  targetName: string;
  wager: number;
  declarerScore: number;
  targetScore: number;
  totalPot: number;
  startedAt: string;
}

export interface QuickDeposit {
  label: string;
  value: number;
}

// ─── Tab ids (web Tab / MineSubTab) ──────────────────────────────────────────

export type Tab = 'mine' | 'browse' | 'form';
export type MineSubTab = 'overview' | 'challenges' | 'wars' | 'stats' | 'activity';

// ─── Constants ───────────────────────────────────────────────────────────────

export const EMBLEM_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '🐍', label: '🐍 Viper Snake' },
  { value: '👑', label: '👑 Royal Crown' },
  { value: '🥷', label: '🥷 Cyber Ninja' },
  { value: '🔥', label: '🔥 Phoenix Fire' },
  { value: '⚡', label: '⚡ Lightning Bolt' },
  { value: '💎', label: '💎 Diamond Shield' },
];

export const DEFAULT_EMBLEM = '🐍';

/** Activity log icon per type (web ACTIVITY_ICONS). */
export const ACTIVITY_ICONS: Record<string, string> = {
  join: '⬆️',
  leave: '⬇️',
  deposit: '💰',
  create: '🎯',
  promote: '⬆️',
  demote: '⬇️',
  challenge_claim: '🏆',
  level_up: '⭐',
  withdraw: '💰',
  payout: '💰',
  shop_purchase: '🛒',
  war_declare: '⚔️',
  war_end: '🏆',
  settings: '⚙️',
  invite: '📨',
  request: '📩',
};

/** Weekly challenge icon per type (web uses lucide Coins/UserMinus/MessageSquare/Zap). */
export const CHALLENGE_ICONS: Record<string, string> = {
  treasury_target: '💰',
  recruitment_drive: '👥',
  chat_activity: '💬',
  deposit_streak: '⚡',
};

/**
 * Real, implemented level effects — identical copy to web PERK_ROADMAP:
 * challenge targets/rewards scale with level, XP Windfall grants Level × 500
 * XP, recruitment target caps at 5 (min(L,5)).
 */
export const PERK_ROADMAP: Array<{ level: number; title: string; desc: string }> = [
  { level: 1, title: 'Base', desc: '30 member slots · weekly challenges' },
  { level: 2, title: 'Bigger Challenges', desc: 'Treasury Target reward: 2,000c' },
  { level: 3, title: 'Higher Targets', desc: 'Syndicate Comms: 30 messages' },
  { level: 5, title: 'Elite Windfall', desc: 'XP Windfall grants 2,500 XP' },
  { level: 10, title: 'Legendary Syndicate', desc: 'Treasury Target: 20,000c / 10,000c reward' },
];

/**
 * Clan Shop catalog — identical ids / costs / copy as the web shop route and
 * overview cards. Server prices: 15000 / 8000 / 5000.
 */
export const SHOP_ITEMS: Array<{ id: string; name: string; cost: number; desc: string; emoji: string }> = [
  { id: 'member_expansion', name: 'Member Expansion', cost: 15000, desc: '+5 max member slots', emoji: '👥' },
  { id: 'xp_windfall', name: 'XP Windfall', cost: 8000, desc: 'Instant Level × 500 XP', emoji: '⚡' },
  { id: 'war_shield', name: 'War Shield', cost: 5000, desc: 'Block war declarations 7 days', emoji: '🛡️' },
];

export const WAR_KILL_TARGET = 50; // first clan to 50 real-player kills wins the pot
export const WAR_MIN_WAGER = 1000; // minimum wager per clan; total pot = wager × 2

/** Rank text colors (web RANK_COLORS: Leader amber-300 / Co-Leader bronze / Viper slate-400). */
export const RANK_COLORS: Record<string, string> = {
  Leader: '#FCD34D', // web text-amber-300
  'Co-Leader': theme.bronze, // web text-bronze (#7A5F3A)
  Viper: theme.mutedForeground, // web text-slate-400 (#94A3B8)
};

/** Rank badge palette (web RANK_BG tint boxes). */
export const RANK_BADGE: Record<string, { fg: string; bg: string; border: string }> = {
  Leader: { fg: '#FCD34D', bg: 'rgba(245,158,11,0.1)', border: 'rgba(245,158,11,0.3)' }, // web text-amber-300 bg-amber-500/10 border-amber-500/30
  'Co-Leader': { fg: theme.bronze, bg: 'rgba(122,95,58,0.1)', border: 'rgba(122,95,58,0.3)' }, // web text-bronze bg-bronze/10 border-bronze/30
  Viper: { fg: theme.mutedForeground, bg: 'rgba(100,116,139,0.1)', border: 'rgba(100,116,139,0.3)' }, // web text-slate-400 bg-slate-500/10 border-slate-500/30
};

// ─── Date helpers (port of web lib/date-utils.ts) ────────────────────────────

export function timeAgo(date: string | Date): string {
  const now = Date.now();
  const then = typeof date === 'string' ? new Date(date).getTime() : date.getTime();
  const diff = Math.max(0, now - then);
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

/** Check if a lastSeenAt timestamp is within 5 minutes (considered online). */
export function isOnline(lastSeenAt: string): boolean {
  return Date.now() - new Date(lastSeenAt).getTime() < 5 * 60 * 1000;
}
