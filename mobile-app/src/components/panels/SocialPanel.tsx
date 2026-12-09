// ============================================================================
// SocialPanel.tsx — native port of web social-panel.tsx (+ social/* tabs).
// Web-exact pass 2026-11-26: LIVE-DOM canvas-probed at 390x844 (dark + light).
// ============================================================================
// Full web tab set, same order + labels:
//   My Friends · Followers · Following · Rivals · Search Players · Gift History
// Section 1 = amber invite-friends share bar (STN-13): native Share.share on
// iOS/Android; navigator.share → clipboard + toast on web. The code comes
// from player.referralCode or GET /api/player/referral (the STN-04 Profile
// panel hosts the full referral program — the Social spec carries ONLY the
// invite bar).
// Endpoints (identical to web):
//   friends   GET  /api/friends/list            { friends, pendingReceived, pendingSent, blocked }
//   send      POST /api/friends/request         { userTag }
//   cancel    DEL  /api/friends/request?userTag=X
//   accept    POST /api/friends/accept          { userTag }
//   decline   POST /api/friends/remove          { userTag }
//   remove    POST /api/friends/remove          { userTag }
//   gift      POST /api/friends/gift            { userTag, amount: 25 }
//   block     POST /api/friends/block           { userTag }
//   unblock   DEL  /api/friends/block?userTag=X
//   followers GET  /api/player/follow?type=followers
//   following GET  /api/player/follow?type=following
//   follow    POST /api/player/follow           { tag }   (toggle — web parity)
//   rivals    GET/POST /api/rivals              { tag, name?, action: 'add' | 'remove' }
//   search    GET  /api/players/search?query=&country=&limit=&offset=
//   countries GET  /api/players/countries
//   recent    GET  /api/players/recent?limit=5  (Killed by → Friend/Rival actions)
//   history   GET  /api/friends/history?type=all|sent|received&limit=30
// NOTE: the parent HomeScreen already provides the vertical ScrollView — no
// nested vertical scrolling here (only the country strip scrolls).
//
// Web-exact fixes (this pass):
//   · panel root = the FULL-BLEED web card (rounded-2xl border-slate-800/80
//     bg-slate-900/60 p-2.5 shadow-md; light = bg-white border-amber-200).
//     HomeScreen mounts this panel with panelContentFullBleed (pad 0).
//   · notify() → the shell toast host (web notify() renders a toast overlay,
//     never an inline notice box).
//   · radii follow the site scale: lg 10 · xl 14 (web --radius 0.625rem).
//   · line heights: text-xs → 16 · text-sm → 20 · text-[10px] → 15 ·
//     text-[11px] → 16.5 · mono 10px rows → 14.3 (Geist Mono normal).
// ============================================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Platform, Pressable, Share, StyleSheet, TextInput, View,
} from 'react-native';
import { Text } from '@/components/AppText';
import * as Clipboard from 'expo-clipboard';
import { apiJson } from '@/lib/api';
import { theme, Loading, GlowBlob, useStyles, getThemeMode } from '@/components/ui';
import {
  UsersIcon, UserPlusIcon, UserMinusIcon, CrosshairIcon, GlobeIcon, GiftIcon,
  LinkIcon, Share2Icon,
} from '@/lib/icons';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import { monoFamily } from '@/lib/fonts';

import { FriendsTab } from './social/FriendsTab';
import { FollowersTab } from './social/FollowersTab';
import { FollowingTab } from './social/FollowingTab';
import { GiftsTab, type GiftFilter } from './social/GiftsTab';
import { SearchTab, SEARCH_PAGE_SIZE } from './social/SearchTab';
import { PaginationStrip, SocialEmptyBox, SkeletonCards, V4, L, R } from './social/_bits';
import {
  type SubTab, type FriendItem, type PendingRequestItem, type BlockedPlayerItem,
  type SearchPlayer, type FollowItem, type CountryOption, type RecentMatch,
  type RivalRow, type ReferralData, type GiftEntry, mapFriendRow, mapPendingRow,
  mapBlockedRow, mapSearchRow, mapFollowerRow, mapFollowingRow, mapGiftRow,
  mapRivalRow, mapReferralRow,
} from './social/_types';

// ─── Constants ────────────────────────────────────────────────────────────────

// Web tab labels + order + icons (STN-13 fix 4 — Users / UserPlus / UserMinus /
// Crosshair / Globe / Gift; 12px, inheriting the active/inactive tab colors).
const TABS: Array<{ id: SubTab; label: string; icon: React.ComponentType<{ size?: number; color?: string }> }> = [
  { id: 'friends', label: 'My Friends', icon: UsersIcon },
  { id: 'followers', label: 'Followers', icon: UserPlusIcon },
  { id: 'following', label: 'Following', icon: UserMinusIcon },
  { id: 'rivals', label: 'Rivals', icon: CrosshairIcon },
  { id: 'search', label: 'Search Players', icon: GlobeIcon },
  { id: 'gifts', label: 'Gift History', icon: GiftIcon },
];

const GIFT_AMOUNT = 25; // web: POST /api/friends/gift { userTag, amount: 25 }
const GIFT_COOLDOWN_MS = 30_000;
const RECENT_MATCH_LIMIT = 5; // web: /api/players/recent?limit=5
const GIFT_HISTORY_LIMIT = 30; // web: /api/friends/history?...&limit=30

interface Notice { tone: 'success' | 'info' | 'error'; text: string }

type Row = Record<string, unknown>;

type ToastTone = 'success' | 'error' | 'info';

/** Server error message first, web's network-error copy as fallback. */
function errText(e: unknown): string {
  const msg = e instanceof Error ? e.message : '';
  return msg || 'Network error. Please try again.';
}

// ─── Component ────────────────────────────────────────────────────────────────

export function SocialPanel({
  onInspectPlayer,
  onToast,
}: {
  onInspectPlayer?: (tag: string) => void;
  /** Shell toast host (web notify() → toast overlay). Inline notice only as a
   *  fallback when the host is absent. */
  onToast?: (msg: string, tone?: ToastTone) => void;
}) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  const { player, refresh } = useAuth();

  const aliveRef = useRef(true);
  const giftTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  useEffect(() => () => {
    aliveRef.current = false;
    giftTimersRef.current.forEach((t) => clearTimeout(t));
    giftTimersRef.current.clear();
  }, []);

  // Tab state (web: sub)
  const [sub, setSub] = useState<SubTab>('friends');
  const [notice, setNotice] = useState<Notice | null>(null);

  // Web notify() — toast overlay when the shell host is wired, inline as a
  // last resort (never both).
  const notify = useCallback((text: string, tone: ToastTone) => {
    if (onToast) { onToast(text, tone); return; }
    setNotice({ tone, text });
  }, [onToast]);

  // ── Referral (GET /api/player/referral — invite-bar code source) ──
  const [referral, setReferral] = useState<ReferralData | null>(null);

  // ── Friends state ──
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [pendingReceived, setPendingReceived] = useState<PendingRequestItem[]>([]);
  const [pendingSent, setPendingSent] = useState<PendingRequestItem[]>([]);
  const [blockedPlayers, setBlockedPlayers] = useState<BlockedPlayerItem[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [addFriendInput, setAddFriendInput] = useState('');
  const [addFriendLoading, setAddFriendLoading] = useState(false);
  const [giftCooldowns, setGiftCooldowns] = useState<Set<string>>(new Set());

  // ── Recent matches (Friends tab "Killed by" rows — web FIX KILL-1) ──
  const [recentMatches, setRecentMatches] = useState<RecentMatch[]>([]);
  const [killedByTags, setKilledByTags] = useState<Set<string>>(new Set());
  const [addedRivalTags, setAddedRivalTags] = useState<Set<string>>(new Set());

  // ── Followers / Following state ──
  const [followers, setFollowers] = useState<FollowItem[]>([]);
  const [following, setFollowing] = useState<FollowItem[]>([]);
  const [followersLoading, setFollowersLoading] = useState(false);
  const [followingLoading, setFollowingLoading] = useState(false);
  const [followedBackTags, setFollowedBackTags] = useState<Set<string>>(new Set());

  // ── Search state ──
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCountry, setSearchCountry] = useState('ALL');
  const [searchResults, setSearchResults] = useState<SearchPlayer[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchOffset, setSearchOffset] = useState(0);
  const [searchPage, setSearchPage] = useState(1); // web searchPage
  const [searchPageSize, setSearchPageSize] = useState(SEARCH_PAGE_SIZE); // web searchPageSize
  const [countries, setCountries] = useState<CountryOption[]>([]);

  // ── Gift history state ──
  const [giftHistory, setGiftHistory] = useState<GiftEntry[]>([]);
  const [giftHistoryLoading, setGiftHistoryLoading] = useState(false);
  const [giftHistoryFilter, setGiftHistoryFilter] = useState<GiftFilter>('all');

  // ── Rivals state (web RivalsTab has no add-input — STN-13 fix 6) ──
  const [rivals, setRivals] = useState<RivalRow[]>([]);
  const [rivalsLoading, setRivalsLoading] = useState(false);
  const [rivalPage, setRivalPage] = useState(1); // web rivalPage
  const [rivalPageSize, setRivalPageSize] = useState(25); // web rivalPageSize

  /* ================================================================ */
  /*  Data fetchers                                                     */
  /* ================================================================ */

  const fetchFriends = useCallback(async () => {
    setFriendsLoading(true);
    try {
      const data = await apiJson<{
        friends?: Row[]; pendingReceived?: Row[]; pendingSent?: Row[]; blocked?: Row[];
      }>('/api/friends/list');
      if (!aliveRef.current) return;
      setFriends((data.friends ?? []).map(mapFriendRow));
      setPendingReceived((data.pendingReceived ?? []).map(mapPendingRow));
      setPendingSent((data.pendingSent ?? []).map(mapPendingRow));
      setBlockedPlayers((data.blocked ?? []).map(mapBlockedRow));
    } catch { /* silent — web parity */ }
    finally { if (aliveRef.current) setFriendsLoading(false); }
  }, []);

  const fetchFollowers = useCallback(async () => {
    setFollowersLoading(true);
    try {
      const data = await apiJson<{ followers?: Row[] }>('/api/player/follow?type=followers');
      if (!aliveRef.current) return;
      const items = (data.followers ?? []).map(mapFollowerRow);
      setFollowers(items);
      // Pre-populate already-followed-back tags (web parity).
      setFollowedBackTags(new Set(items.filter((i) => i.isFollowingBack).map((i) => i.userTag ?? i.followerUserTag ?? '')));
    } catch { /* silent */ }
    finally { if (aliveRef.current) setFollowersLoading(false); }
  }, []);

  const fetchFollowing = useCallback(async () => {
    setFollowingLoading(true);
    try {
      const data = await apiJson<{ following?: Row[] }>('/api/player/follow?type=following');
      if (!aliveRef.current) return;
      setFollowing((data.following ?? []).map(mapFollowingRow));
    } catch { /* silent */ }
    finally { if (aliveRef.current) setFollowingLoading(false); }
  }, []);

  const fetchRivals = useCallback(async () => {
    setRivalsLoading(true);
    try {
      const data = await apiJson<{ rivals?: Row[] }>('/api/rivals');
      if (!aliveRef.current) return;
      setRivals((data.rivals ?? []).map(mapRivalRow));
    } catch { /* silent */ }
    finally { if (aliveRef.current) setRivalsLoading(false); }
  }, []);

  const fetchGiftHistory = useCallback(async (type: GiftFilter) => {
    setGiftHistoryLoading(true);
    try {
      const data = await apiJson<{ entries?: Row[] }>(`/api/friends/history?type=${type}&limit=${GIFT_HISTORY_LIMIT}`);
      if (!aliveRef.current) return;
      setGiftHistory((data.entries ?? []).map(mapGiftRow));
    } catch { /* silent */ }
    finally { if (aliveRef.current) setGiftHistoryLoading(false); }
  }, []);

  const fetchCountries = useCallback(async () => {
    try {
      const data = await apiJson<{ countries?: Row[] }>('/api/players/countries');
      if (!aliveRef.current) return;
      setCountries((data.countries ?? []).map((c) => ({
        code: typeof c.code === 'string' ? c.code : '',
        name: typeof c.name === 'string' ? c.name : typeof c.code === 'string' ? c.code : '',
        count: typeof c.count === 'number' ? c.count : 0,
      })).filter((c) => c.code.length > 0));
    } catch { /* silent */ }
  }, []);

  const runSearch = useCallback(async (query: string, country: string, offset: number, append: boolean, limitOverride?: number) => {
    // Web parity: empty query + ALL countries clears the results.
    if (!query.trim() && country === 'ALL') {
      setSearchResults([]);
      setSearchTotal(0);
      setSearchOffset(0);
      return;
    }
    setSearchLoading(true);
    try {
      // Query built manually — URLSearchParams is not a guaranteed Hermes
      // global (see profile/MatchHistorySection.tsx for the same call).
      // SECOND-AUDIT FIX #20: limitOverride — changeSearchPageSize used to
      // call runSearch in the same tick as setSearchPageSize(size), but the
      // closure still held the OLD size → duplicate request with the wrong
      // limit. Callers that just changed the size pass it explicitly.
      const limit = limitOverride ?? searchPageSize;
      let qs = `query=${encodeURIComponent(query)}&country=${encodeURIComponent(country)}&limit=${limit}`;
      if (offset > 0) qs += `&offset=${offset}`;
      const data = await apiJson<{ players?: Row[]; total?: number }>(`/api/players/search?${qs}`);
      if (!aliveRef.current) return;
      const items = (data.players ?? []).map(mapSearchRow);
      setSearchResults((prev) => (append ? [...prev, ...items] : items));
      setSearchTotal(typeof data.total === 'number' ? data.total : offset + items.length);
      setSearchOffset(offset + items.length);
    } catch (e) { notify(errText(e), 'error'); }
    finally { if (aliveRef.current) setSearchLoading(false); }
  }, [searchPageSize, notify]);

  const fetchRecentMatches = useCallback(async () => {
    try {
      const data = await apiJson<{ matches?: Row[] }>(`/api/players/recent?limit=${RECENT_MATCH_LIMIT}`);
      if (!aliveRef.current) return;
      const matches: RecentMatch[] = (data.matches ?? []).map((m) => ({
        arenaName: typeof m.arenaName === 'string' ? m.arenaName : 'Arena',
        status: typeof m.status === 'string' ? m.status : '',
        chipsEarned: typeof m.chipsEarned === 'number' ? m.chipsEarned : 0,
        chipsLost: typeof m.chipsLost === 'number' ? m.chipsLost : 0,
        kills: typeof m.kills === 'number' ? m.kills : 0,
        snakeLength: typeof m.snakeLength === 'number' ? m.snakeLength : 0,
        durationSec: typeof m.durationSec === 'number' ? m.durationSec : 0,
        createdAt: typeof m.createdAt === 'string' ? m.createdAt : '',
        isOnline: m.isOnline === true,
        killerName: typeof m.killerName === 'string' ? m.killerName : null,
        killerTag: typeof m.killerTag === 'string' ? m.killerTag : null,
        killerIsBot: typeof m.killerIsBot === 'boolean' ? m.killerIsBot : null,
      }));
      setRecentMatches(matches);
      // FIX KILL-1 preseed — a killer tag that is already a friend / pending
      // request / rival shows as Sent / Rival ✓ instead of re-inviting.
      const preseed = await Promise.all([
        apiJson<{ friends?: Array<{ userTag?: unknown }>; pendingSent?: Array<{ userTag?: unknown }> }>('/api/friends/list'),
        apiJson<{ rivals?: Array<{ rivalTag?: unknown }> }>('/api/rivals'),
      ]).catch(() => null);
      if (!preseed || !aliveRef.current) return;
      const [fr, rv] = preseed;
      const known = new Set([
        ...(fr.friends ?? []).map((f) => (typeof f.userTag === 'string' ? f.userTag : '')),
        ...(fr.pendingSent ?? []).map((f) => (typeof f.userTag === 'string' ? f.userTag : '')),
      ].filter((t) => t.length > 0));
      const rivalTags = new Set([
        ...(rv.rivals ?? []).map((r) => (typeof r.rivalTag === 'string' ? r.rivalTag : '')),
      ].filter((t) => t.length > 0));
      setKilledByTags((prev) => {
        const next = new Set(prev);
        for (const m of matches) if (m.killerTag && known.has(m.killerTag)) next.add(m.killerTag);
        return next;
      });
      setAddedRivalTags((prev) => {
        const next = new Set(prev);
        for (const m of matches) if (m.killerTag && rivalTags.has(m.killerTag)) next.add(m.killerTag);
        return next;
      });
    } catch { /* ignore — best-effort */ }
  }, []);

  /* ---- Effects ---- */

  useEffect(() => {
    void fetchFriends();
    void fetchFollowers();
    void fetchFollowing();
    void fetchRivals();
    void fetchRecentMatches();
  }, [fetchFriends, fetchFollowers, fetchFollowing, fetchRivals, fetchRecentMatches]);

  useEffect(() => { if (sub === 'gifts') void fetchGiftHistory(giftHistoryFilter); }, [sub, giftHistoryFilter, fetchGiftHistory]);
  useEffect(() => { if (sub === 'search') void fetchCountries(); }, [sub, fetchCountries]);
  useEffect(() => { if (sub === 'followers') void fetchFollowers(); }, [sub, fetchFollowers]);
  useEffect(() => { if (sub === 'following') void fetchFollowing(); }, [sub, fetchFollowing]);

  // Referral — GET /api/player/referral (real field shape; see header).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiJson<Row>('/api/player/referral');
        if (cancelled) return;
        setReferral({
          referralCode: typeof data.referralCode === 'string' ? data.referralCode : null,
          hasReferrer: data.hasReferrer === true,
          referrerName: typeof data.referrerName === 'string' ? data.referrerName : null,
          referrerCode: typeof data.referrerCode === 'string' ? data.referrerCode : null,
          referrals: (Array.isArray(data.referrals) ? data.referrals : []).map(mapReferralRow),
        });
      } catch { /* silent — invite bar falls back to "Loading your invite link…" */ }
    })();
    return () => { cancelled = true; };
  }, []);

  /* ================================================================ */
  /*  Handlers (endpoints + copy identical to web social-panel.tsx)     */
  /* ================================================================ */

  const handleAddFriend = async () => {
    // Send the tag as typed — the API resolves it case-insensitively.
    const tag = addFriendInput.trim();
    if (!tag) { notify('Please enter a player tag or name.', 'error'); return; }
    setAddFriendLoading(true);
    setNotice(null);
    playSfx('click');
    try {
      await apiJson('/api/friends/request', { method: 'POST', body: JSON.stringify({ userTag: tag }) });
      haptic('cash');
      notify(`Friend request sent to ${tag}! 🤝`, 'success');
      setAddFriendInput('');
      await fetchFriends();
    } catch (e) { notify(errText(e), 'error'); }
    finally { if (aliveRef.current) setAddFriendLoading(false); }
  };

  const handleAcceptFriend = async (req: PendingRequestItem) => {
    setNotice(null);
    playSfx('click');
    try {
      await apiJson('/api/friends/accept', { method: 'POST', body: JSON.stringify({ userTag: req.userTag }) });
      haptic('cash');
      notify(`Accepted friend request from ${req.name}! 🤝`, 'success');
      await fetchFriends();
    } catch (e) { notify(errText(e), 'error'); }
  };

  const handleDeclineFriend = async (req: PendingRequestItem) => {
    playSfx('click');
    try {
      await apiJson('/api/friends/remove', { method: 'POST', body: JSON.stringify({ userTag: req.userTag }) });
      notify(`Declined friend request from ${req.name}.`, 'info');
      await fetchFriends();
    } catch { /* silent — web parity */ }
  };

  // Cancel a PENDING request WE sent — DELETE /api/friends/request?userTag=X.
  const handleCancelSentRequest = async (req: PendingRequestItem) => {
    playSfx('click');
    try {
      await apiJson(`/api/friends/request?userTag=${encodeURIComponent(req.userTag)}`, { method: 'DELETE' });
      notify(`Friend request to ${req.name} cancelled.`, 'info');
      await fetchFriends();
    } catch (e) { notify(errText(e), 'error'); }
  };

  const handleRemoveFriend = async (f: FriendItem) => {
    playSfx('click');
    try {
      await apiJson('/api/friends/remove', { method: 'POST', body: JSON.stringify({ userTag: f.userTag }) });
      notify(`Removed ${f.name} from friends list.`, 'info');
      await fetchFriends();
    } catch (e) { notify(errText(e), 'error'); }
  };

  const handleSendGift = async (f: FriendItem) => {
    if (giftCooldowns.has(f.userTag)) return;
    setGiftCooldowns((prev) => new Set(prev).add(f.userTag));
    playSfx('click');
    try {
      await apiJson('/api/friends/gift', { method: 'POST', body: JSON.stringify({ userTag: f.userTag, amount: GIFT_AMOUNT }) });
      haptic('cash');
      playSfx('cash');
      notify(`Sent 25c gift to ${f.name}! 🎁`, 'success');
      await refresh();
    } catch (e) {
      notify(errText(e), 'error');
      setGiftCooldowns((prev) => { const n = new Set(prev); n.delete(f.userTag); return n; });
      return;
    }
    const t = setTimeout(() => {
      setGiftCooldowns((prev) => { const n = new Set(prev); n.delete(f.userTag); return n; });
      giftTimersRef.current.delete(f.userTag);
    }, GIFT_COOLDOWN_MS);
    giftTimersRef.current.set(f.userTag, t);
  };

  const handleBlockFriend = async (f: FriendItem) => {
    playSfx('click');
    try {
      await apiJson('/api/friends/block', { method: 'POST', body: JSON.stringify({ userTag: f.userTag }) });
      notify(`Blocked ${f.name}.`, 'info');
      await fetchFriends();
    } catch (e) { notify(errText(e), 'error'); }
  };

  const handleUnblock = async (b: BlockedPlayerItem) => {
    playSfx('click');
    try {
      await apiJson(`/api/friends/block?userTag=${encodeURIComponent(b.userTag)}`, { method: 'DELETE' });
      notify(`Unblocked ${b.name}. They can send you requests again.`, 'success');
      await fetchFriends();
    } catch (e) { notify(errText(e), 'error'); }
  };

  const handleConnectSearch = async (p: SearchPlayer) => {
    playSfx('click');
    try {
      await apiJson('/api/friends/request', { method: 'POST', body: JSON.stringify({ userTag: p.userTag }) });
      haptic('cash');
      notify(`Connected with ${p.name}! 🤝`, 'success');
      await fetchFriends();
      // Re-fetch search so the relation badge updates (Connect → Sent).
      await runSearch(searchQuery, searchCountry, 0, false);
    } catch (e) { notify(errText(e), 'error'); }
  };

  // POST /api/player/follow { tag } — toggle follow (web handleFollowBack).
  const handleFollowBack = async (tag: string, name: string) => {
    playSfx('click');
    try {
      await apiJson('/api/player/follow', { method: 'POST', body: JSON.stringify({ tag }) });
      haptic('cash');
      setFollowedBackTags((prev) => new Set(prev).add(tag));
      notify(`Now following ${name}! 🤝`, 'success');
    } catch (e) { notify(errText(e), 'error'); }
  };

  // Same toggle endpoint for unfollow (web handleUnfollow).
  const handleUnfollow = async (tag: string, name: string) => {
    playSfx('click');
    try {
      await apiJson('/api/player/follow', { method: 'POST', body: JSON.stringify({ tag }) });
      setFollowing((prev) => prev.filter((f) => (f.userTag ?? f.followingUserTag) !== tag));
      notify(`Unfollowed ${name}.`, 'info');
      void fetchFollowers(); // keep the Follow Back badge in sync
    } catch (e) { notify(errText(e), 'error'); }
  };

  // FIX KILL-1 — add friend directly from a "Killed by" row.
  const handleAddFriendFromMatch = async (m: RecentMatch) => {
    const tag = m.killerTag;
    if (!tag) return;
    setKilledByTags((prev) => new Set(prev).add(tag));
    playSfx('click');
    try {
      await apiJson('/api/friends/request', { method: 'POST', body: JSON.stringify({ userTag: tag }) });
      notify(`Friend request sent to ${m.killerName ?? tag}`, 'success');
    } catch {
      setKilledByTags((prev) => { const n = new Set(prev); n.delete(tag); return n; });
      notify('Could not send friend request', 'error');
    }
  };

  // FIX KILL-1 — add rival directly from a "Killed by" row (revenge list).
  const handleAddRivalFromMatch = async (m: RecentMatch) => {
    const tag = m.killerTag;
    if (!tag) return;
    setAddedRivalTags((prev) => new Set(prev).add(tag));
    playSfx('click');
    try {
      await apiJson('/api/rivals', { method: 'POST', body: JSON.stringify({ tag, name: m.killerName ?? '', action: 'add' }) });
      notify(`${m.killerName ?? tag} added to rivals — time for a rematch!`, 'success');
      void fetchRivals();
    } catch {
      setAddedRivalTags((prev) => { const n = new Set(prev); n.delete(tag); return n; });
      notify('Could not add rival', 'error');
    }
  };

  // Remove-rival — the server route has no DELETE handler; the web removes via
  // POST /api/rivals { tag, action: 'remove' } (RivalsTab.handleRemove).
  const handleRemoveRival = async (r: RivalRow) => {
    playSfx('click');
    try {
      const data = await apiJson<{ isRival?: boolean }>('/api/rivals', {
        method: 'POST',
        body: JSON.stringify({ tag: r.rivalTag, action: 'remove' }),
      });
      if (data.isRival === false) {
        setRivals((prev) => prev.filter((x) => x.rivalTag !== r.rivalTag));
        notify(`${r.rivalName || r.rivalTag} removed from rivals.`, 'success');
      }
    } catch (e) { notify(errText(e), 'error'); }
  };

  const handleRivalFollowBack = async (r: RivalRow) => {
    playSfx('click');
    try {
      await apiJson('/api/player/follow', { method: 'POST', body: JSON.stringify({ tag: r.rivalTag }) });
      notify(`Now following ${r.rivalName || r.rivalTag}!`, 'success');
      void fetchFollowing();
    } catch (e) { notify(errText(e), 'error'); }
  };

  /* ---- Search plumbing ---- */

  // STN-13 fix 2 — debounced as-you-type search (web parity, 300ms).
  // Country changes still fire immediately (changeSearchCountry); Enter
  // submits instantly and cancels the pending debounce.
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (sub !== 'search') return;
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setSearchPage(1); // web debounce resets to page 1
      void runSearch(searchQuery, searchCountry, 0, false);
    }, 300);
    return () => { if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current); };
  }, [sub, searchQuery, searchCountry, runSearch]);

  const submitSearch = () => {
    if (searchDebounceRef.current) { clearTimeout(searchDebounceRef.current); searchDebounceRef.current = null; }
    void runSearch(searchQuery, searchCountry, 0, false);
  };
  const changeSearchCountry = (code: string) => {
    setSearchCountry(code);
    void runSearch(searchQuery, code, 0, false);
  };
  // Web SearchTab Pagination — page/size drives the offset fetch.
  const gotoSearchPage = (p: number) => {
    setSearchPage(p);
    void runSearch(searchQuery, searchCountry, (p - 1) * searchPageSize, false);
  };
  const changeSearchPageSize = (size: number) => {
    setSearchPageSize(size);
    setSearchPage(1);
    void runSearch(searchQuery, searchCountry, 0, false, size);
  };

  /* ---- Invite share (STN-13 Section 1) ---- */

  // Web fallback — copies the invite link to the clipboard (expo-clipboard
  // covers web via navigator.clipboard) + toast feedback.
  const copyInviteLink = async () => {
    const c = referral?.referralCode ?? player?.referralCode ?? '';
    if (!c) return;
    try {
      await Clipboard.setStringAsync(`https://naagmoney.com/?ref=${c}`);
      haptic('tickOn');
      // Web social-panel.tsx:424 — clipboard-fallback toast copy (S12).
      notify('Invite link copied! Paste it anywhere.', 'success');
    } catch { notify('Clipboard is unavailable on this device.', 'error'); }
  };

  // Native share sheet on iOS/Android; web tries navigator.share first and
  // falls back to the clipboard helper (web handleShareInvite parity).
  const handleShareInvite = async () => {
    const c = referral?.referralCode ?? player?.referralCode ?? '';
    if (!c) { notify('Could not generate invite link. Try again.', 'error'); return; }
    const url = `https://naagmoney.com/?ref=${c}`;
    playSfx('click');
    if (Platform.OS === 'web') {
      const navShare = (navigator as unknown as {
        share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
      }).share;
      if (typeof navShare === 'function') {
        try {
          await navShare({ title: 'NaagMoney — Join me in the arena!', url });
          return;
        } catch { /* share sheet cancelled — fall through to clipboard */ }
      }
      await copyInviteLink();
      return;
    }
    try { await Share.share({ message: url }); } catch { /* share sheet dismissed */ }
  };

  if (!player) return <Loading label="LOADING SOCIAL…" />;

  /* ================================================================ */
  /*  Render                                                            */
  /* ================================================================ */

  const code = referral?.referralCode ?? player.referralCode ?? null;
  const noticeColor = notice
    ? notice.tone === 'success' ? theme.success : notice.tone === 'error' ? theme.danger : theme.mutedForeground
    : theme.mutedForeground;

  // STN-13 Section 1 — amber invite-friends share bar pinned to the top of
  // the panel (the full referral program lives in the STN-04 Profile panel).
  const renderInviteBar = () => (
    <View style={[styles.inviteBar, light ? styles.inviteBarLight : styles.inviteBarDark]}>
      <LinkIcon size={14} color={light ? L.gold : V4.gold} />
      <View style={styles.inviteTextCol}>
        <Text style={[styles.inviteTitle, light ? styles.inviteTitleLight : styles.inviteTitleDark]}>Invite friends, earn rewards</Text>
        <Text style={[styles.inviteLink, light ? styles.inviteLinkLight : styles.inviteLinkDark]} numberOfLines={1}>
          {code ? `naagmoney.com/?ref=${code}` : 'Loading your invite link…'}
        </Text>
      </View>
      <Pressable
        onPress={() => void handleShareInvite()}
        style={({ pressed }) => [styles.shareBtn, light ? styles.shareBtnLight : styles.shareBtnDark, pressed && { transform: [{ scale: 0.97 }] }]}
        accessibilityRole="button"
        accessibilityLabel="Share invite link"
      >
        <Share2Icon size={12} color={light ? L.ink : '#020618'} />
        <Text style={[styles.shareBtnText, light ? styles.shareBtnTextLight : styles.shareBtnTextDark]}>Share</Text>
      </Pressable>
    </View>
  );

  const renderTabStrip = () => (
    <View style={[styles.tabStrip, light ? styles.tabStripLight : styles.tabStripDark]}>
      {TABS.map((t) => {
        const active = sub === t.id;
        const count = t.id === 'friends'
          ? friends.length
          : t.id === 'followers'
            ? followers.length
            : t.id === 'following'
              ? following.length
              : null;
        const label = count !== null ? `${t.label} (${count})` : t.label;
        const Icon = t.icon;
        return (
          <Pressable
            key={t.id}
            style={({ pressed }) => [styles.tabBtn, active && (light ? styles.tabBtnActiveLight : styles.tabBtnActiveDark), pressed && styles.pressed]}
            onPress={() => { setSub(t.id); playSfx('click'); }}
          >
            {/* STN-13 fix 4 — 12px tab icons in the active/inactive color */}
            <Icon size={12} color={active ? (light ? L.amberBadgeText : '#A37D4D') : light ? L.slate600 : V4.slate500} />
            <Text style={[styles.tabText, light ? styles.tabTextLight : styles.tabTextDark, active && (light ? styles.tabTextActiveLight : styles.tabTextActiveDark)]} numberOfLines={1}>{label}</Text>
            {/* STN-13 fix 3 — rose count pill with the pending-request count */}
            {t.id === 'friends' && pendingReceived.length > 0 ? (
              <View style={styles.reqBadge}>
                <Text style={styles.reqBadgeText}>
                  {pendingReceived.length > 99 ? '99+' : pendingReceived.length}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );

  const renderRivals = () => (
    <View style={{ gap: 12 }}>
      {/* STN-13 fix 6 — web heading (no add-input, no "N MARKED" badge) */}
      <View style={styles.sectionHeading}>
        <CrosshairIcon size={14} color={light ? L.gold : V4.orange300} />
        <Text style={[styles.rivalsHeading, light ? styles.rivalsHeadingLight : styles.rivalsHeadingDark]}>Your Rivals ({rivals.length})</Text>
      </View>

      {rivalsLoading && rivals.length === 0 ? <SkeletonCards count={3} /> : null}
      {!rivalsLoading && rivals.length === 0 ? (
        <SocialEmptyBox
          icon={<CrosshairIcon size={28} color={light ? '#334155' : V4.slate600} />}
          title="No Rivals Yet"
          hint={'Inspect any player and click "Add Rival" to track your nemesis!'}
        />
      ) : null}
      {rivals.slice((rivalPage - 1) * rivalPageSize, rivalPage * rivalPageSize).map((r) => {
        const totalEncounters = r.timesKilledBy + r.timesKilledYou;
        const winRate = totalEncounters > 0 ? Math.round((r.timesKilledBy / totalEncounters) * 100) : 0;
        return (
          <View key={r.id} style={[styles.rivalRow, light ? styles.rivalRowLight : styles.rivalRowDark]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
              <View style={[styles.rivalTile, light ? styles.rivalTileLight : styles.rivalTileDark]}>
                <Text style={styles.rivalEmoji}>⚔️</Text>
              </View>
              <View style={{ flexShrink: 1, gap: 1 }}>
                {/* Rival name → public dossier (web RivalsTab: name button +
                    ExternalLink icon, social-panel.tsx:883) */}
                {onInspectPlayer ? (
                  <Pressable
                    onPress={() => onInspectPlayer(r.rivalTag)}
                    accessibilityLabel="View profile"
                    style={({ pressed }) => [styles.inspectNameWrap, pressed && styles.pressed]}
                  >
                    <Text style={[styles.rivalName, light ? styles.rivalNameLight : styles.rivalNameDark]} numberOfLines={1}>{r.rivalName || r.rivalTag}</Text>
                    <Text style={styles.inspectGlyph}>⤢</Text>
                  </Pressable>
                ) : (
                  <Text style={[styles.rivalName, light ? styles.rivalNameLight : styles.rivalNameDark]} numberOfLines={1}>{r.rivalName || r.rivalTag}</Text>
                )}
                <Text style={styles.playerTag} numberOfLines={1}>
                  #{r.rivalTag}
                </Text>
              </View>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={[styles.wlText, { color: light ? L.emeraldText : V4.emerald400 }]}>W:{r.timesKilledBy}</Text>
                <Text style={styles.playerTag}>/</Text>
                <Text style={[styles.wlText, { color: light ? L.redText : V4.rose400 }]}>L:{r.timesKilledYou}</Text>
              </View>
              {/* web :898 — WR pill: emerald-500/10 text-emerald-400 ·
                  rose-500/10 text-rose-400 (S10 — replaces the success/danger
                  ChipBadge tones). */}
              <View
                style={[
                  styles.wrPill,
                  winRate >= 50 ? styles.wrPillWin : styles.wrPillLoss,
                ]}
              >
                <Text
                  style={[
                    styles.wrPillText,
                    { color: winRate >= 50 ? (light ? L.emeraldText : V4.emerald400) : light ? L.redText : V4.rose400 },
                  ]}
                >
                  {winRate}% WR
                </Text>
              </View>
              {/* STN-13 fix 6 — 9px text links (web text-bronze / text-slate-500) */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable onPress={() => void handleRivalFollowBack(r)} accessibilityRole="button">
                  {({ pressed }) => (
                    <Text style={[styles.rivalLink, { color: light ? L.gold : V4.gold, opacity: pressed ? 0.7 : 1 }]}>+Friend</Text>
                  )}
                </Pressable>
                <Pressable onPress={() => void handleRemoveRival(r)} accessibilityRole="button">
                  {({ pressed }) => (
                    <Text style={[styles.rivalLink, { color: pressed ? (light ? L.redText : V4.rose400) : light ? L.slate600 : V4.slate500 }]}>Remove</Text>
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        );
      })}
      {/* web RivalsTab always renders Pagination (social-panel.tsx:917) */}
      <PaginationStrip
        page={rivalPage}
        pageSize={rivalPageSize}
        total={rivals.length}
        onPageChange={setRivalPage}
        onPageSizeChange={(size) => {
          setRivalPageSize(size);
          setRivalPage(1);
        }}
      />
    </View>
  );

  return (
    // STN-13 fix 19 — panel root = the FULL-BLEED web card itself
    // (rounded-2xl border-slate-800/80 bg-slate-900/60 p-2.5 shadow-md
    // overflow-hidden; light = bg-white border-amber-200 gold-tinted shadow).
    <View style={[styles.panelRoot, light ? styles.panelRootLight : styles.panelRootDark]}>
      <GlowBlob color={light ? 'rgba(180,83,9,0.08)' : 'rgba(165,129,0,0.1)'} size={200} style={{ top: -48, right: -48 }} />
      {renderInviteBar()}
      {renderTabStrip()}

      {/* Action notice — inline fallback only when no shell toast host */}
      {notice ? (
        <View style={[styles.notice, { borderColor: noticeColor }]}>
          <Text style={[styles.noticeText, { color: noticeColor }]}>{notice.text}</Text>
        </View>
      ) : null}

      {/* Add friend bar — visible on every tab (web parity). The web button is
          never disabled for an empty input — it toasts an error instead. */}
      <View style={styles.inputRow}>
        <TextInput
          style={[styles.addInput, light ? styles.addInputLight : styles.addInputDark]}
          value={addFriendInput}
          onChangeText={setAddFriendInput}
          placeholder="Enter Player Tag (e.g. VM-XXXXXX)..."
          placeholderTextColor={light ? V4.slate500 : V4.slate500}
          autoCapitalize="none"
          onSubmitEditing={() => void handleAddFriend()}
          returnKeyType="send"
        />
        {/* STN-13 fix 5 — amber Add Friend CTA (web bg-amber-500 + UserPlus) */}
        <Pressable
          onPress={() => void handleAddFriend()}
          disabled={addFriendLoading}
          style={({ pressed }) => [
            styles.addFriendBtn,
            light ? styles.addFriendBtnLight : styles.addFriendBtnDark,
            addFriendLoading && styles.addFriendBtnDisabled,
            pressed && styles.pressed,
          ]}
          accessibilityRole="button"
          accessibilityLabel="Add friend"
        >
          {addFriendLoading ? (
            <ActivityIndicator size="small" color={light ? L.ink : '#020618'} />
          ) : (
            <UserPlusIcon size={12} color={light ? L.ink : '#020618'} />
          )}
          <Text style={[styles.addFriendText, light ? styles.addFriendTextLight : styles.addFriendTextDark]}>Add Friend</Text>
        </Pressable>
      </View>

      {/* ==================== FRIENDS TAB ==================== */}
      {sub === 'friends' ? (
        <FriendsTab
          friends={friends}
          pendingReceived={pendingReceived}
          pendingSent={pendingSent}
          blockedPlayers={blockedPlayers}
          recentMatches={recentMatches}
          friendsLoading={friendsLoading}
          giftCooldowns={giftCooldowns}
          killedByTags={killedByTags}
          addedRivalTags={addedRivalTags}
          onAddFriendFromMatch={(m) => void handleAddFriendFromMatch(m)}
          onAddRivalFromMatch={(m) => void handleAddRivalFromMatch(m)}
          onAccept={(req) => void handleAcceptFriend(req)}
          onDecline={(req) => void handleDeclineFriend(req)}
          onRemove={(f) => void handleRemoveFriend(f)}
          onGift={(f) => void handleSendGift(f)}
          onBlock={(f) => void handleBlockFriend(f)}
          onUnblock={(b) => void handleUnblock(b)}
          onCancelSent={(req) => void handleCancelSentRequest(req)}
          onInspect={onInspectPlayer}
        />
      ) : null}

      {/* ==================== FOLLOWERS TAB ==================== */}
      {sub === 'followers' ? (
        <FollowersTab
          followers={followers}
          followersLoading={followersLoading}
          followedBackTags={followedBackTags}
          onFollowBack={(tag, name) => void handleFollowBack(tag, name)}
        />
      ) : null}

      {/* ==================== FOLLOWING TAB ==================== */}
      {sub === 'following' ? (
        <FollowingTab
          following={following}
          followingLoading={followingLoading}
          onUnfollow={(tag, name) => void handleUnfollow(tag, name)}
        />
      ) : null}

      {/* ==================== RIVALS TAB ==================== */}
      {sub === 'rivals' ? renderRivals() : null}

      {/* ==================== SEARCH TAB ==================== */}
      {sub === 'search' ? (
        <SearchTab
          searchQuery={searchQuery}
          searchCountry={searchCountry}
          countries={countries}
          searchResults={searchResults}
          searchTotal={searchTotal}
          searchLoading={searchLoading}
          playerUserTag={player.userTag}
          page={searchPage}
          pageSize={searchPageSize}
          onPageChange={gotoSearchPage}
          onPageSizeChange={changeSearchPageSize}
          onSearchQueryChange={setSearchQuery}
          onSearchCountryChange={changeSearchCountry}
          onSendFriend={(p) => void handleConnectSearch(p)}
          onSubmit={submitSearch}
          onInspect={onInspectPlayer}
        />
      ) : null}

      {/* ==================== GIFT HISTORY TAB ==================== */}
      {sub === 'gifts' ? (
        <GiftsTab
          giftHistory={giftHistory}
          giftHistoryLoading={giftHistoryLoading}
          giftHistoryFilter={giftHistoryFilter}
          onFilterChange={setGiftHistoryFilter}
        />
      ) : null}
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
  pressed: { opacity: 0.85 },
  // ── Panel root — the FULL-BLEED web card (web social-panel.tsx:659):
  //    rounded-2xl border-slate-800/80 bg-slate-900/60 shadow-md p-2.5.
  panelRoot: {
    gap: 10, // web mb-2.5 between invite bar / tabs / add bar
    overflow: 'hidden',
    borderRadius: R.xxl, // web rounded-2xl = 16
    borderWidth: 1,
    padding: 10, // web p-2.5 (mobile)
    boxShadow: light
      ? 'rgba(180,83,9,0.08) 0px 2px 6px -1px, rgba(180,83,9,0.05) 0px 1px 3px 0px'
      : '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)', // web shadow-md
  },
  panelRootDark: { borderColor: 'rgba(29,41,61,0.8)', backgroundColor: 'rgba(15,23,43,0.6)' },
  panelRootLight: { borderColor: L.amberBc, backgroundColor: L.white },
  // ── STN-13 fix 1 — invite-friends share bar (Section 1) ──
  inviteBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8, // web gap-2
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    padding: 8, // web p-2 (mobile)
  },
  inviteBarDark: { borderColor: 'rgba(165,129,0,0.2)', backgroundColor: 'rgba(165,129,0,0.05)' }, // border-gold/20 bg-gold/5
  inviteBarLight: { borderColor: 'rgba(254,154,0,0.4)', backgroundColor: L.white }, // border-amber-500/40 bg-white
  inviteTextCol: { flex: 1, minWidth: 0, gap: 1 },
  // web :668 — font-black text-gold-bright (S1); light → ink fw700
  inviteTitle: { fontSize: 11, lineHeight: 16, fontWeight: '900' },
  inviteTitleDark: { color: V4.goldBright },
  inviteTitleLight: { color: L.ink, fontWeight: '700' },
  inviteLink: {
    fontSize: 10, // web text-[10px]
    lineHeight: 15,
    fontWeight: '700',
    flexShrink: 1,
    fontFamily: monoFamily('700'), // web font-mono
  },
  inviteLinkDark: { color: 'rgba(255,255,255,0.5)' }, // web dark:text-white/50
  inviteLinkLight: { color: L.ink },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4, // web gap-1 (mobile)
    borderWidth: 1,
    borderRadius: R.lg, // web rounded-lg = 10
    paddingHorizontal: 10, // web px-2.5
    paddingVertical: 4, // web py-1
    minHeight: 26,
  },
  shareBtnDark: { backgroundColor: V4.amber500, borderColor: V4.amber600 }, // bg-amber-500 border-amber-600
  shareBtnLight: { backgroundColor: L.amber500, borderColor: L.amber600 },
  shareBtnText: { fontSize: 11, lineHeight: 16, fontWeight: '900' }, // web font-black text-slate-950
  shareBtnTextDark: { color: '#020618' },
  shareBtnTextLight: { color: L.ink, fontWeight: '800' }, // light font-black → 800
  // ── Tab strip (web :686) — bg-slate-950 p-1 rounded-xl border-slate-800/60
  tabStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4, // web gap-1 (mobile)
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    padding: 4, // web p-1
  },
  tabStripDark: { backgroundColor: V4.slate950, borderColor: 'rgba(29,41,61,0.6)' },
  tabStripLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4, // web gap-1
    borderRadius: R.lg, // web rounded-lg = 10
    paddingHorizontal: 8, // web px-2
    paddingVertical: 4, // web py-1
    borderWidth: 1,
    borderColor: 'transparent',
  },
  // Active — web PanelTabBtn color="violet" → #7A5F3A33 bg / #7A5F3A66 border
  // / text #A37D4D (dark); light override → amber-100/amber-500/amber-800.
  tabBtnActiveDark: { backgroundColor: 'rgba(122,95,58,0.2)', borderColor: 'rgba(122,95,58,0.4)' },
  tabBtnActiveLight: { backgroundColor: L.amberBadgeBg, borderColor: L.activeBc },
  tabText: { fontSize: 10, lineHeight: 15, fontWeight: '700' }, // web text-[10px] font-bold
  tabTextDark: { color: V4.slate500 },
  tabTextLight: { color: L.slate600 },
  tabTextActiveDark: { color: '#A37D4D' },
  tabTextActiveLight: { color: L.amberBadgeText },
  // STN-13 fix 3 — rose count pill for incoming requests (web bg-rose-500).
  reqBadge: {
    backgroundColor: V4.rose500, // web bg-rose-500 → #FF2056 (v4.1)
    borderRadius: 999,
    minWidth: 14,
    height: 14,
    paddingHorizontal: 2, // web px-0.5
    alignItems: 'center',
    justifyContent: 'center',
  },
  reqBadgeText: { color: '#FFFFFF', fontSize: 8, fontWeight: '700', lineHeight: 11 },
  // Inline notice fallback (web uses the toast overlay)
  notice: {
    borderWidth: 1,
    borderRadius: R.lg,
    backgroundColor: light ? L.ivory : V4.slate950,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noticeText: { fontSize: 12, fontWeight: '700', lineHeight: 17 },
  // ── Add friend bar (web :696) ──
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 }, // web gap-2
  addInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    paddingHorizontal: 10, // web px-2.5
    paddingVertical: 6, // web py-1.5
    fontSize: 11, // web text-[11px]
    lineHeight: 16,
  },
  addInputDark: { backgroundColor: V4.slate950, borderColor: V4.slate800, color: '#FFFFFF' }, // dark:bg-slate-950 border-slate-800
  addInputLight: { backgroundColor: L.ivory, borderColor: L.amberBc, color: L.ink, fontWeight: '700' },
  // STN-13 fix 5 — Add Friend CTA (web bg-amber-500 border-amber-600 rounded-xl).
  addFriendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6, // web gap-1.5
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    paddingHorizontal: 12, // web px-3
    paddingVertical: 6, // web py-1.5
    minHeight: 30, // web 6 + lh 16 + 6 + border 2
  },
  addFriendBtnDark: { backgroundColor: V4.amber500, borderColor: V4.amber600 },
  addFriendBtnLight: { backgroundColor: L.amber500, borderColor: L.amber600 },
  addFriendBtnDisabled: { opacity: 0.5 }, // web disabled:opacity-50
  addFriendText: { fontSize: 11, lineHeight: 16, fontWeight: '900', letterSpacing: 0.55, textTransform: 'uppercase' }, // web text-[11px] font-black uppercase tracking-wider
  addFriendTextDark: { color: '#020618' },
  addFriendTextLight: { color: L.ink, fontWeight: '800' },
  // ── Rivals tab (web :856-927) ──
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rivalsHeading: {
    fontSize: 12, // web text-xs
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6, // web tracking-wider @12px = 0.6
  },
  rivalsHeadingDark: { color: V4.orange300 }, // web text-orange-300
  rivalsHeadingLight: { color: L.gold },
  // web :898 — WR pill (S10): emerald-500/10 text-emerald-400 · rose-500/10 text-rose-400
  wrPill: {
    paddingHorizontal: 6, // web px-1.5
    paddingVertical: 2, // web py-0.5
    borderRadius: R.r4, // web rounded = 4
    alignSelf: 'flex-start',
  },
  wrPillWin: { backgroundColor: 'rgba(0,188,125,0.1)' }, // web bg-emerald-500/10
  wrPillLoss: { backgroundColor: 'rgba(255,32,86,0.1)' }, // web bg-rose-500/10
  wrPillText: { fontSize: 9, lineHeight: 13, fontWeight: '700' },
  rivalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    padding: 8, // web p-2 (mobile)
  },
  rivalRowDark: { borderColor: 'rgba(255,105,0,0.15)', backgroundColor: 'rgba(255,105,0,0.05)' }, // web border-orange-500/15 bg-orange-500/5 (v4.1 orange-500 #FF6900)
  rivalRowLight: { borderColor: 'rgba(180,83,9,0.15)', backgroundColor: 'rgba(180,83,9,0.05)' },
  rivalTile: {
    width: 32, // web w-8 h-8
    height: 32,
    borderRadius: R.lg, // web rounded-lg = 10
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rivalTileDark: { borderColor: 'rgba(255,105,0,0.3)', backgroundColor: 'rgba(255,105,0,0.1)' }, // web border-orange-500/30 bg-orange-500/10
  rivalTileLight: { borderColor: 'rgba(180,83,9,0.3)', backgroundColor: 'rgba(180,83,9,0.1)' },
  rivalEmoji: { fontSize: 14 },
  rivalName: { fontWeight: '700', fontSize: 13, lineHeight: 18 }, // web text-xs sm:text-sm font-bold (mobile 13)
  rivalNameDark: { color: V4.orange300 }, // web text-orange-200 → light override… web dark: text-orange-200; canvas: text-orange-300
  rivalNameLight: { color: L.gold },
  rivalLink: { fontSize: 9, lineHeight: 13 }, // web text-[9px] text links
  playerTag: { color: V4.slate500, fontSize: 10, lineHeight: 14.3, fontFamily: monoFamily('700') }, // web font-mono text-slate-500 (mono 700 cut — tags/counts)
  wlText: { fontSize: 10, lineHeight: 14.3, fontWeight: '800', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') },
  // Inspectable player-name buttons (web: name <button> + ExternalLink icon)
  inspectNameWrap: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1, maxWidth: '100%' },
  inspectGlyph: { color: light ? L.slate600 : V4.slate500, fontSize: 11 },
  });
}

export default SocialPanel;
