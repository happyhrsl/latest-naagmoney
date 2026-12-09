// ============================================================================
// _types.ts — shared data shapes + mappers for the Social panel tabs.
// Native port of web social/_types.ts (venom-arena-client). The mappers parse
// raw API rows defensively so strict TS never trusts the wire shape.
// ============================================================================

// ──── Tab ids (web SubTab — labels rendered in SocialPanel tab strip) ───────

export type SubTab = 'friends' | 'followers' | 'following' | 'rivals' | 'search' | 'gifts';

// ──── Item shapes (mirror web _types.ts) ─────────────────────────────────────

export interface FriendItem {
  id: string;
  userTag: string;
  name: string;
  country: string;
  level: number;
  bankedChips: number;
  online: boolean;
  skinColor: string;
  clanTag: string | null;
}

export interface PendingRequestItem {
  id: string;
  userTag: string;
  name: string;
  country: string;
  level: number;
  bankedChips: number;
  online: boolean;
  skinColor: string;
}

export interface BlockedPlayerItem {
  id: string;
  userTag: string;
  name: string;
  country: string;
  level: number;
  skinColor: string;
}

export type SearchRelation = 'none' | 'friend' | 'pending_sent' | 'pending_received';

export interface SearchPlayer {
  userTag: string;
  name: string;
  country: string;
  level: number;
  bankedChips: number;
  clanTag: string | null;
  online: boolean;
  relation: SearchRelation;
}

export interface GiftEntry {
  id: string;
  amount: number;
  createdAt: string;
  direction: 'sent' | 'received';
  player: { name: string; userTag: string };
}

export interface FollowItem {
  followerId?: string;
  followerName?: string;
  followerUserTag?: string;
  followerCountry?: string;
  followingId?: string;
  followingName?: string;
  followingUserTag?: string;
  followingCountry?: string;
  name?: string;
  userTag?: string;
  country?: string;
  isFollowingBack?: boolean;
}

export interface CountryOption {
  code: string;
  name: string;
  count: number;
}

export interface RecentMatch {
  arenaName: string;
  status: string;
  chipsEarned: number;
  chipsLost: number;
  kills: number;
  snakeLength: number;
  durationSec: number;
  createdAt: string;
  isOnline: boolean;
  // FIX KILL-1: who killed the player in this match (online deaths only).
  // killerIsBot=false + killerTag present → real player → UI offers
  // Friend / Rival actions on the row (web parity).
  killerName?: string | null;
  killerTag?: string | null;
  killerIsBot?: boolean | null;
}

export interface RivalRow {
  id: string;
  rivalTag: string;
  rivalName: string;
  timesKilledBy: number;
  timesKilledYou: number;
  lastEncounterAt: string | null;
  createdAt: string;
  country?: string;
  bankedChips?: number;
  level?: number;
}

// GET /api/player/referral — real field shape (audit FIX-9: the old native
// card read referredCount/totalReward which the API never returned).
export interface ReferralEntry {
  id: string;
  referredName: string;
  status: string;
  matchesPlayed: number;
  createdAt: string;
}

export interface ReferralData {
  referralCode: string | null;
  hasReferrer: boolean;
  referrerName: string | null;
  referrerCode: string | null;
  referrals: ReferralEntry[];
}

// ──── Helpers ────────────────────────────────────────────────────────────────

export function deriveSkinColor(tag: string): string {
  const palette = ['#10b981', '#a855f7', '#eab308', '#ef4444', '#06b6d4', '#f97316', '#ec4899', '#8b5cf6'];
  let hash = 0;
  for (let i = 0; i < tag.length; i++) hash = tag.charCodeAt(i) + ((hash << 5) - hash);
  return palette[Math.abs(hash) % palette.length] ?? '#10b981';
}

/** Native port of web lib/date-utils timeAgo. */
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

// ──── Defensive row mappers (GET /api/friends/list) ──────────────────────────

type Row = Record<string, unknown>;

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

export function mapFriendRow(p: Row): FriendItem {
  const tag = str(p.userTag);
  return {
    id: str(p.id, tag),
    userTag: tag,
    name: str(p.name, tag),
    country: str(p.country),
    level: num(p.level, 1),
    bankedChips: num(p.bankedChips, 0),
    online: p.online === true,
    skinColor: deriveSkinColor(tag),
    clanTag: str(p.clanTag) || null,
  };
}

export function mapPendingRow(p: Row): PendingRequestItem {
  const tag = str(p.userTag);
  return {
    id: str(p.id, tag),
    userTag: tag,
    name: str(p.name, tag),
    country: str(p.country),
    level: num(p.level, 1),
    bankedChips: num(p.bankedChips, 0),
    online: p.online === true,
    skinColor: deriveSkinColor(tag),
  };
}

export function mapBlockedRow(p: Row): BlockedPlayerItem {
  const tag = str(p.userTag);
  return {
    id: str(p.id, tag),
    userTag: tag,
    name: str(p.name, tag),
    country: str(p.country),
    level: num(p.level, 1),
    skinColor: deriveSkinColor(tag),
  };
}

// GET /api/players/search — relation annotated rows
export function mapSearchRow(p: Row): SearchPlayer {
  const tag = str(p.userTag);
  const relation = str(p.relation, 'none');
  return {
    userTag: tag,
    name: str(p.name, tag),
    country: str(p.country),
    level: num(p.level, 1),
    bankedChips: num(p.bankedChips, 0),
    clanTag: str(p.clanTag) || null,
    online: p.online === true,
    relation: relation === 'friend' || relation === 'pending_sent' || relation === 'pending_received'
      ? relation
      : 'none',
  };
}

// GET /api/player/follow?type=followers — web maps follower* + fallback keys
export function mapFollowerRow(f: Row): FollowItem {
  return {
    followerId: str(f.followerId) || str(f.id),
    followerName: str(f.followerName) || str(f.name),
    followerUserTag: str(f.followerUserTag) || str(f.userTag),
    followerCountry: str(f.followerCountry) || str(f.country),
    name: str(f.followerName) || str(f.name),
    userTag: str(f.followerUserTag) || str(f.userTag),
    country: str(f.followerCountry) || str(f.country),
    isFollowingBack: f.isFollowingBack === true,
  };
}

// GET /api/player/follow?type=following
export function mapFollowingRow(f: Row): FollowItem {
  return {
    followingId: str(f.followingId) || str(f.id),
    followingName: str(f.followingName) || str(f.name),
    followingUserTag: str(f.followingUserTag) || str(f.userTag),
    followingCountry: str(f.followingCountry) || str(f.country),
    name: str(f.followingName) || str(f.name),
    userTag: str(f.followingUserTag) || str(f.userTag),
    country: str(f.followingCountry) || str(f.country),
  };
}

// GET /api/friends/history — gift ledger entries
export function mapGiftRow(g: Row): GiftEntry {
  const player = (g.player ?? {}) as Row;
  return {
    id: str(g.id),
    amount: num(g.amount, 0),
    createdAt: str(g.createdAt),
    direction: g.direction === 'received' ? 'received' : 'sent',
    player: { name: str(player.name), userTag: str(player.userTag) },
  };
}

// GET /api/rivals
export function mapRivalRow(r: Row): RivalRow {
  return {
    id: str(r.id, str(r.rivalTag)),
    rivalTag: str(r.rivalTag),
    rivalName: str(r.rivalName, str(r.rivalTag)),
    timesKilledBy: num(r.timesKilledBy, 0),
    timesKilledYou: num(r.timesKilledYou, 0),
    lastEncounterAt: typeof r.lastEncounterAt === 'string' ? r.lastEncounterAt : null,
    createdAt: str(r.createdAt),
    country: str(r.country) || undefined,
    bankedChips: typeof r.bankedChips === 'number' ? r.bankedChips : undefined,
    level: typeof r.level === 'number' ? r.level : undefined,
  };
}

// GET /api/player/referral — referrals[]
export function mapReferralRow(r: Row): ReferralEntry {
  return {
    id: str(r.id),
    referredName: str(r.referredName),
    status: str(r.status, 'pending'),
    matchesPlayed: num(r.matchesPlayed, 0),
    createdAt: str(r.createdAt),
  };
}
