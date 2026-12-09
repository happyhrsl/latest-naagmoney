'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { countryFlag, type InspectedPlayer } from '@/lib/game-config';
import {
  GlowBlob,
  NotSignedIn,
  PanelSkeleton,
  notify,
  type ToastFn,
} from './_panel-primitives';
import {
  Users, Globe, UserPlus, Gift, Loader2,
  ExternalLink,
  Crosshair, UserMinus, UserCheck,
  Share2, Link as LinkIcon,
} from 'lucide-react';
import { PanelTabBtn } from '@/components/ui/panel-tab-btn';

// Sub-view components
import { FriendsTab } from './social/friends-tab';
import { FollowersTab } from './social/followers-tab';
import { FollowingTab } from './social/following-tab';
import { SearchTab } from './social/search-tab';
import { GiftsTab } from './social/gifts-tab';
import { Pagination } from '@/components/ui/pagination';

// Types & helpers
import {
  deriveSkinColor,
  type SocialPanelProps,
  type SubTab,
  type FriendItem,
  type PendingRequestItem,
  type SearchPlayer,
  type BlockedPlayerItem,
  type GiftEntry,
  type FollowItem,
  type CountryOption,
  type RecentMatch,
} from './social/_types';

/*  Main Component                                                     */
/* ------------------------------------------------------------------ */

export function SocialPanel({ onToast, onInspectPlayer }: SocialPanelProps) {
  const { player, refresh } = useAuth();
  const [sub, setSub] = useState<SubTab>('friends');

  /* ---- Friends state ---- */
  const [friends, setFriends] = useState<FriendItem[]>([]);
  const [pendingReceived, setPendingReceived] = useState<PendingRequestItem[]>([]);
  const [pendingSent, setPendingSent] = useState<PendingRequestItem[]>([]);
  const [blockedPlayers, setBlockedPlayers] = useState<BlockedPlayerItem[]>([]);
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [addFriendInput, setAddFriendInput] = useState('');
  const [addFriendLoading, setAddFriendLoading] = useState(false);
  const [giftCooldowns, setGiftCooldowns] = useState<Set<string>>(new Set());

  /* ---- Search state ---- */
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCountry, setSearchCountry] = useState('ALL');
  const [searchResults, setSearchResults] = useState<SearchPlayer[]>([]);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchOffset, setSearchOffset] = useState(0);
  const [searchPage, setSearchPage] = useState(1);
  const [searchPageSize, setSearchPageSize] = useState(25);
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);

  /* ---- Gift history state ---- */
  const [giftHistory, setGiftHistory] = useState<GiftEntry[]>([]);
  const [giftHistoryLoading, setGiftHistoryLoading] = useState(false);
  const [giftHistoryFilter, setGiftHistoryFilter] = useState<'all' | 'sent' | 'received'>('all');

  /* ---- Recent matches state ---- */
  const [recentMatches, setRecentMatches] = useState<RecentMatch[]>([]);
  // FIX KILL-1: per-tag action state for the "Killed by" rows in Recent Matches
  const [killedByTags, setKilledByTags] = useState<Set<string>>(new Set());
  const [addedRivalTags, setAddedRivalTags] = useState<Set<string>>(new Set());

  /* ---- Followers / Following state ---- */
  const [followers, setFollowers] = useState<FollowItem[]>([]);
  const [following, setFollowing] = useState<FollowItem[]>([]);
  const [followersLoading, setFollowersLoading] = useState(false);
  const [followingLoading, setFollowingLoading] = useState(false);
  const [followedBackTags, setFollowedBackTags] = useState<Set<string>>(new Set());

  /* ================================================================ */
  /*  Data fetchers                                                     */
  /* ================================================================ */

  const fetchFriends = useCallback(async () => {
    setFriendsLoading(true);
    try {
      const res = await fetch('/api/friends/list');
      if (!res.ok) return;
      const data = await res.json();
      setFriends((data.friends ?? []).map((f: Record<string, unknown>) => ({
        id: f.id as string,
        userTag: f.userTag as string,
        name: f.name as string,
        country: (f.country as string) || '',
        level: f.level as number,
        bankedChips: (f.bankedChips as number) ?? 0,
        online: f.online as boolean,
        skinColor: deriveSkinColor(f.userTag as string),
        clanTag: (f.clanTag as string) || null,
      })));
      setPendingReceived((data.pendingReceived ?? []).map((f: Record<string, unknown>) => ({
        id: f.id as string,
        userTag: f.userTag as string,
        name: f.name as string,
        country: (f.country as string) || '',
        level: f.level as number,
        bankedChips: (f.bankedChips as number) ?? 0,
        online: f.online as boolean,
        skinColor: deriveSkinColor(f.userTag as string),
      })));
      setPendingSent((data.pendingSent ?? []).map((f: Record<string, unknown>) => ({
        id: f.id as string,
        userTag: f.userTag as string,
        name: f.name as string,
        country: (f.country as string) || '',
        level: f.level as number,
        bankedChips: (f.bankedChips as number) ?? 0,
        online: f.online as boolean,
        skinColor: deriveSkinColor(f.userTag as string),
      })));
      setBlockedPlayers((data.blocked ?? []).map((f: Record<string, unknown>) => ({
        id: f.id as string,
        userTag: f.userTag as string,
        name: f.name as string,
        country: (f.country as string) || '',
        level: f.level as number,
        skinColor: deriveSkinColor(f.userTag as string),
      })));
    } catch {
      /* silent */
    } finally {
      setFriendsLoading(false);
    }
  }, []);

  const fetchCountries = useCallback(async () => {
    try {
      const res = await fetch('/api/players/countries');
      if (!res.ok) return;
      const data = await res.json();
      setCountries(data.countries ?? []);
    } catch {
      /* silent */
    }
  }, []);

  const fetchSearch = useCallback(async (query: string, country: string, offset: number, append = false) => {
    if (!query.trim() && country === 'ALL') {
      setSearchResults([]);
      setSearchTotal(0);
      setSearchOffset(0);
      return;
    }
    setSearchLoading(true);
    try {
      const params = new URLSearchParams({ query, country, limit: String(searchPageSize) });
      if (offset > 0) params.set('offset', String(offset));
      const res = await fetch(`/api/players/search?${params}`);
      if (!res.ok) return;
      const data = await res.json();
      const items = (data.players ?? []) as SearchPlayer[];
      setSearchResults(append ? [...(searchResults), ...items] : items);
      setSearchTotal(data.total ?? items.length);
      setSearchOffset(offset + items.length);
    } catch {
      /* silent */
    } finally {
      setSearchLoading(false);
    }
  }, []);

  const fetchGiftHistory = useCallback(async (type: 'all' | 'sent' | 'received') => {
    setGiftHistoryLoading(true);
    try {
      const res = await fetch(`/api/friends/history?type=${type}&limit=30`);
      if (!res.ok) return;
      const data = await res.json();
      setGiftHistory(data.entries ?? []);
    } catch {
      /* silent */
    } finally {
      setGiftHistoryLoading(false);
    }
  }, []);

  const fetchRecentMatches = useCallback(async () => {
    try {
      const res = await fetch('/api/players/recent?limit=5');
      if (res.ok) {
        const data = await res.json();
        setRecentMatches(data.matches ?? []);
        // FIX KILL-1: pre-seed "Friend" button state — a tag that is already a
        // friend or has a pending request shows as Sent instead of re-inviting.
        try {
          const [fr, rv] = await Promise.all([fetch('/api/friends/list'), fetch('/api/rivals')]);
          if (fr.ok) {
            const fd = await fr.json();
            const known = new Set<string>([
              ...((fd.friends ?? []) as Array<{ userTag: string }>).map(f => f.userTag),
              ...((fd.pendingSent ?? []) as Array<{ userTag: string }>).map(f => f.userTag),
            ]);
            setKilledByTags(prev => {
              const next = new Set(prev);
              for (const m of (data.matches ?? []) as RecentMatch[]) {
                if (m.killerTag && known.has(m.killerTag)) next.add(m.killerTag);
              }
              return next;
            });
          }
          if (rv.ok) {
            const rd = await rv.json();
            const rivalTags = new Set<string>(((rd.rivals ?? []) as Array<{ rivalTag: string }>).map(r => r.rivalTag));
            setAddedRivalTags(prev => {
              const next = new Set(prev);
              for (const m of (data.matches ?? []) as RecentMatch[]) {
                if (m.killerTag && rivalTags.has(m.killerTag)) next.add(m.killerTag);
              }
              return next;
            });
          }
        } catch { /* best-effort preseed */ }
      }
    } catch { /* ignore */ }
  }, []);

  const fetchFollowers = useCallback(async () => {
    setFollowersLoading(true);
    try {
      const res = await fetch('/api/player/follow?type=followers');
      if (!res.ok) return;
      const data = await res.json();
      const items: FollowItem[] = (data.followers ?? []).map((f: Record<string, unknown>) => ({
        followerId: (f.followerId as string) || (f.id as string) || '',
        followerName: (f.followerName as string) || (f.name as string) || '',
        followerUserTag: (f.followerUserTag as string) || (f.userTag as string) || '',
        followerCountry: (f.followerCountry as string) || (f.country as string) || '',
        name: (f.followerName as string) || (f.name as string) || '',
        userTag: (f.followerUserTag as string) || (f.userTag as string) || '',
        country: (f.followerCountry as string) || (f.country as string) || '',
        isFollowingBack: (f.isFollowingBack as boolean) ?? false,
      }));
      setFollowers(items);
      // Pre-populate already-followed-back tags
      setFollowedBackTags(new Set(items.filter((i) => i.isFollowingBack).map((i) => i.userTag ?? i.followerUserTag ?? '')));
    } catch {
      /* silent */
    } finally {
      setFollowersLoading(false);
    }
  }, []);

  const fetchFollowing = useCallback(async () => {
    setFollowingLoading(true);
    try {
      const res = await fetch('/api/player/follow?type=following');
      if (!res.ok) return;
      const data = await res.json();
      const items: FollowItem[] = (data.following ?? []).map((f: Record<string, unknown>) => ({
        followingId: (f.followingId as string) || (f.id as string) || '',
        followingName: (f.followingName as string) || (f.name as string) || '',
        followingUserTag: (f.followingUserTag as string) || (f.userTag as string) || '',
        followingCountry: (f.followingCountry as string) || (f.country as string) || '',
        name: (f.followingName as string) || (f.name as string) || '',
        userTag: (f.followingUserTag as string) || (f.userTag as string) || '',
        country: (f.followingCountry as string) || (f.country as string) || '',
      }));
      setFollowing(items);
    } catch {
      /* silent */
    } finally {
      setFollowingLoading(false);
    }
  }, []);

  /* ---- Effects ---- */

  useEffect(() => { fetchFriends(); fetchRecentMatches(); }, [fetchFriends, fetchRecentMatches]);

  // FIX KILL-1: add friend directly from a "Killed by" row in Recent Matches
  const handleAddFriendFromMatch = useCallback(async (m: RecentMatch) => {
    if (!m.killerTag) return;
    setKilledByTags(prev => new Set(prev).add(m.killerTag!));
    try {
      const res = await fetch('/api/friends/request', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: m.killerTag }),
      });
      if (!res.ok) {
        setKilledByTags(prev => { const n = new Set(prev); n.delete(m.killerTag!); return n; });
        notify('Could not send friend request', 'error', onToast);
      } else {
        notify(`Friend request sent to ${m.killerName}`, 'success', onToast);
      }
    } catch {
      setKilledByTags(prev => { const n = new Set(prev); n.delete(m.killerTag!); return n; });
      notify('Could not send friend request', 'error', onToast);
    }
  }, [onToast]);

  // FIX KILL-1: add rival directly from a "Killed by" row (revenge list)
  const handleAddRivalFromMatch = useCallback(async (m: RecentMatch) => {
    if (!m.killerTag) return;
    const prevTags = addedRivalTags;
    setAddedRivalTags(prev => new Set(prev).add(m.killerTag!));
    try {
      const res = await fetch('/api/rivals', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: m.killerTag, name: m.killerName, action: 'add' }),
      });
      if (!res.ok) {
        setAddedRivalTags(prevTags);
        notify('Could not add rival', 'error', onToast);
      } else {
        notify(`${m.killerName} added to rivals — time for a rematch!`, 'success', onToast);
      }
    } catch {
      setAddedRivalTags(prevTags);
      notify('Could not add rival', 'error', onToast);
    }
  }, [addedRivalTags, onToast]);

  useEffect(() => { if (sub === 'search') fetchCountries(); }, [sub, fetchCountries]);

  useEffect(() => {
    if (sub !== 'gifts') return;
    fetchGiftHistory(giftHistoryFilter);
  }, [sub, giftHistoryFilter, fetchGiftHistory]);

  // FIX: fetch followers + following on mount (not just on tab click) so the
  // tab labels show correct counts immediately + the lists are pre-loaded.
  // Previously these only fired when the user clicked the specific tab, so
  // the tab labels showed (0) until clicked.
  useEffect(() => {
    fetchFollowers();
    fetchFollowing();
  }, [fetchFollowers, fetchFollowing]);

  useEffect(() => { if (sub === 'followers') fetchFollowers(); }, [sub, fetchFollowers]);
  useEffect(() => { if (sub === 'following') fetchFollowing(); }, [sub, fetchFollowing]);

  /* ---- Debounced search ---- */
  useEffect(() => {
    if (sub !== 'search') return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setSearchPage(1);
      fetchSearch(searchQuery, searchCountry, 0);
    }, 300);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
  }, [searchQuery, searchCountry, sub, fetchSearch]);

  // ── Share invite link ──
  // Builds a referral link (https://naagmoney.com/?ref=CODE) and shares
  // it via the native share sheet on mobile (WhatsApp, FB, IG, SMS,
  // email — whatever the user has). On desktop (no navigator.share),
  // copies the link to the clipboard + toasts “Copied!”. This is the
  // modern, platform-agnostic “invite your friends” flow — works for
  // ALL login methods (FB/Google/Apple/email/guest) and doesn’t depend
  // on Facebook’s heavily-restricted friend API.
  // MUST be before the `if (!player)` early return — hooks can’t be
  // called conditionally. player is checked inside the callback.
  //
  // BUG FIX (2026-10-19): the previous code fell back to `userTag` when
  // `referralCode` was null. userTag is NOT a valid referral code — no
  // player row has `referralCode = userTag` — so when a friend clicked
  // such a link, the OAuth flow's `db.player.findUnique({ where: { referralCode } })`
  // returned null and the referral was silently dropped. Now we use
  // `referralCode` ONLY, fetched from /api/player/referral (which calls
  // ensureReferralCode) if the player object doesn't have one yet.
  const [shareCode, setShareCode] = useState<string | null>(null);
  useEffect(() => {
    if (player?.referralCode) {
      setShareCode(player.referralCode);
      return;
    }
    // Player object missing referralCode — fetch it from the referral API,
    // which calls ensureReferralCode server-side. This handles stale
    // auth-context state right after signup.
    let cancelled = false;
    fetch('/api/player/referral')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data?.referralCode) setShareCode(data.referralCode);
      })
      .catch(() => { /* best-effort */ });
    return () => { cancelled = true; };
  }, [player?.referralCode]);

  const handleShareInvite = useCallback(async () => {
    const code = shareCode || player?.referralCode;
    if (!code) {
      notify('Could not generate invite link. Try again.', 'error', onToast);
      return;
    }
    const url = `${typeof window !== 'undefined' ? window.location.origin : 'https://naagmoney.com'}/?ref=${code}`;
    const shareData = {
      title: 'NaagMoney — Join me in the arena!',
      text: `Join me in NaagMoney — a global championship snake arena. Use my invite link:`,
      url,
    };
    // Mobile / modern browsers: native share sheet (WhatsApp, FB, IG, SMS…)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(shareData);
        return;
      } catch {
        // User cancelled the share sheet — fall through to copy.
      }
    }
    // Desktop / fallback: copy to clipboard.
    try {
      await navigator.clipboard.writeText(url);
      notify('Invite link copied! Paste it anywhere.', 'success', onToast);
    } catch {
      // Clipboard API blocked (permissions / insecure context) —
      // last-ditch: open a prompt so the user can manually copy.
      window.prompt('Copy your invite link:', url);
    }
  }, [shareCode, player, onToast]);

  if (!player) return <NotSignedIn />;

  /* ================================================================ */
  /*  Handlers                                                          */
  /* ================================================================ */

  async function handleAddFriend() {
    // Send the tag as typed — the API resolves it case-insensitively
    // (tags are generated lowercase, players often type VM-XXXXXX).
    const tag = addFriendInput.trim();
    if (!tag) { notify('Please enter a player tag or name.', 'error', onToast); return; }
    setAddFriendLoading(true);
    try {
      const res = await fetch('/api/friends/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: tag }),
      });
      const data = await res.json();
      if (!res.ok) { notify(data.error || 'Failed to send request.', 'error', onToast); return; }
      setAddFriendInput('');
      notify(`Friend request sent to ${tag}! 🤝`, 'success', onToast);
      await fetchFriends();
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    } finally {
      setAddFriendLoading(false);
    }
  }

  async function handleRemoveFriend(f: FriendItem) {
    try {
      const res = await fetch('/api/friends/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: f.userTag }),
      });
      if (!res.ok) {
        const data = await res.json();
        notify(data.error || 'Failed to remove friend.', 'error', onToast);
        return;
      }
      setFriends((prev) => prev.filter((x) => x.id !== f.id));
      notify(`Removed ${f.name} from friends list.`, 'info', onToast);
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  async function handleAcceptFriend(req: PendingRequestItem) {
    try {
      const res = await fetch('/api/friends/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: req.userTag }),
      });
      if (!res.ok) {
        const data = await res.json();
        notify(data.error || 'Failed to accept request.', 'error', onToast);
        return;
      }
      notify(`Accepted friend request from ${req.name}! 🤝`, 'success', onToast);
      await fetchFriends();
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  async function handleDeclineFriend(req: PendingRequestItem) {
    try {
      await fetch('/api/friends/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: req.userTag }),
      });
      setPendingReceived((prev) => prev.filter((x) => x.id !== req.id));
      notify(`Declined friend request from ${req.name}.`, 'info', onToast);
    } catch {
      /* silent */
    }
  }

  async function handleCancelSentRequest(req: PendingRequestItem) {
    try {
      const res = await fetch(`/api/friends/request?userTag=${encodeURIComponent(req.userTag)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) { notify(data.error || 'Failed to cancel request.', 'error', onToast); return; }
      setPendingSent((prev) => prev.filter((x) => x.id !== req.id));
      notify(`Friend request to ${req.name} cancelled.`, 'info', onToast);
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  async function handleSendGift(f: FriendItem) {
    if (giftCooldowns.has(f.userTag)) return;
    try {
      const res = await fetch('/api/friends/gift', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: f.userTag, amount: 25 }),
      });
      const data = await res.json();
      if (!res.ok) { notify(data.error || 'Failed to send gift.', 'error', onToast); return; }
      notify(`Sent 25c gift to ${f.name}! 🎁`, 'success', onToast);
      void refresh();
      setGiftCooldowns((prev) => new Set(prev).add(f.userTag));
      setTimeout(() => {
        setGiftCooldowns((prev) => {
          const next = new Set(prev);
          next.delete(f.userTag);
          return next;
        });
      }, 30_000);
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  async function handleBlockFriend(f: FriendItem) {
    try {
      const res = await fetch('/api/friends/block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: f.userTag }),
      });
      const data = await res.json();
      if (!res.ok) { notify(data.error || 'Failed to block player.', 'error', onToast); return; }
      setFriends((prev) => prev.filter((x) => x.id !== f.id));
      notify(`Blocked ${f.name}.`, 'info', onToast);
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  async function handleConnectSearch(p: SearchPlayer) {
    try {
      const res = await fetch('/api/friends/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userTag: p.userTag }),
      });
      const data = await res.json();
      if (!res.ok) { notify(data.error || 'Failed to send request.', 'error', onToast); return; }
      notify(`Connected with ${p.name}! 🤝`, 'success', onToast);
      await fetchFriends();
      // Re-fetch search so the relation badge updates (Connect → Sent)
      setSearchOffset(0);
      await fetchSearch(searchQuery, searchCountry, 0);
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  async function handleUnblock(b: BlockedPlayerItem) {
    try {
      const res = await fetch(`/api/friends/block?userTag=${encodeURIComponent(b.userTag)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        notify((data as Record<string, string>).error || 'Failed to unblock.', 'error', onToast);
        return;
      }
      setBlockedPlayers((prev) => prev.filter((x) => x.id !== b.id));
      notify(`Unblocked ${b.name}. They can send you requests again.`, 'success', onToast);
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  function handleLoadMoreSearch() {
    fetchSearch(searchQuery, searchCountry, searchOffset, true);
  }

  async function handleFollowBack(tag: string, name: string) {
    try {
      const res = await fetch('/api/player/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag }),
      });
      const data = await res.json();
      if (!res.ok) { notify(data.error || 'Failed to follow back.', 'error', onToast); return; }
      setFollowedBackTags((prev) => new Set(prev).add(tag));
      notify(`Now following ${name}! 🤝`, 'success', onToast);
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  async function handleUnfollow(tag: string, name: string) {
    try {
      const res = await fetch('/api/player/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag }),
      });
      const data = await res.json();
      if (!res.ok) { notify(data.error || 'Failed to unfollow.', 'error', onToast); return; }
      setFollowing((prev) => prev.filter((f) => (f.userTag ?? f.followingUserTag) !== tag));
      notify(`Unfollowed ${name}.`, 'info', onToast);
    } catch {
      notify('Network error. Please try again.', 'error', onToast);
    }
  }

  function inspect(tag: string, name: string, country: string, level: number, chips: number, clanTag: string | null) {
    if (!onInspectPlayer) return;
    onInspectPlayer({
      userTag: tag,
      name,
      country,
      flag: countryFlag(country),
      level,
      bankedChips: chips,
      clanTag: clanTag || undefined,
    });
  }

  /* ================================================================ */
  /*  JSX                                                               */
  /* ================================================================ */

  return (
    <div className="relative rounded-2xl border border-slate-800/80 bg-slate-900/60 shadow-md p-2.5 sm:p-5 md:p-6 overflow-hidden">
      <GlowBlob color="bg-gold/10" className="-top-12 -right-12 w-56 h-56" />

      {/* Share invite link — prominent bar at the top of the social panel.
          Uses the native share sheet on mobile (WhatsApp, FB, IG, SMS),
          copies to clipboard on desktop. Works for ALL login methods. */}
      <div className="flex items-center gap-2 mb-2.5 sm:mb-4 bg-white dark:bg-gold/5 border border-amber-500/40 dark:border-gold/20 rounded-xl p-2 sm:p-2.5 shadow-sm">
        <LinkIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-600 dark:text-gold shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="text-[11px] sm:text-xs font-black text-slate-950 dark:text-gold-bright">Invite friends, earn rewards</div>
          <div className="text-[10px] sm:text-[11px] text-slate-800 dark:text-white/50 font-mono font-bold truncate">
            {shareCode || player?.referralCode
              ? `naagmoney.com/?ref=${shareCode || player?.referralCode}`
              : 'Loading your invite link…'}
          </div>
        </div>
        <button
          type="button"
          onClick={handleShareInvite}
          className="flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3.5 sm:py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-[11px] sm:text-xs border border-amber-600 shadow transition-all cursor-pointer active:scale-[0.97] shrink-0"
        >
          <Share2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-950 stroke-[2.5]" />
          <span className="text-slate-950 font-black">Share</span>
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800/60 mb-2.5 sm:mb-5">
        <PanelTabBtn active={sub === 'friends'} onClick={() => setSub('friends')} icon={Users} label={`My Friends (${friends.length})`} color="violet" badge={pendingReceived.length} />
        <PanelTabBtn active={sub === 'followers'} onClick={() => setSub('followers')} icon={UserCheck} label={`Followers (${followers.length})`} color="violet" />
        <PanelTabBtn active={sub === 'following'} onClick={() => setSub('following')} icon={UserMinus} label={`Following (${following.length})`} color="violet" />
        <PanelTabBtn active={sub === 'rivals'} onClick={() => setSub('rivals')} icon={Crosshair} label="Rivals" color="violet" />
        <PanelTabBtn active={sub === 'search'} onClick={() => setSub('search')} icon={Globe} label="Search Players" color="violet" />
        <PanelTabBtn active={sub === 'gifts'} onClick={() => setSub('gifts')} icon={Gift} label="Gift History" color="violet" />
      </div>

      {/* Add friend bar */}
      <div className="flex items-center gap-2 mb-2.5 sm:mb-4">
        <input
          type="text"
          value={addFriendInput}
          onChange={(e) => setAddFriendInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') handleAddFriend(); }}
          placeholder="Enter Player Tag (e.g. VM-XXXXXX)..."
          className="flex-1 bg-white dark:bg-slate-950 border border-amber-500/40 dark:border-slate-800 rounded-xl px-2.5 py-1.5 sm:px-3 sm:py-2 text-[11px] sm:text-xs text-slate-950 dark:text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500 shadow-sm"
        />
        <button
          type="button"
          onClick={handleAddFriend}
          disabled={addFriendLoading}
          className="px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-[11px] sm:text-xs uppercase tracking-wider transition flex items-center gap-1.5 border border-amber-600 shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {addFriendLoading ? <Loader2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 animate-spin text-slate-950" /> : <UserPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-950 stroke-[2.5]" />} Add Friend
        </button>
      </div>

      {/* ==================== FRIENDS TAB ==================== */}
      {sub === 'friends' && (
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
          onAddFriendFromMatch={handleAddFriendFromMatch}
          onAddRivalFromMatch={handleAddRivalFromMatch}
          onAccept={handleAcceptFriend}
          onDecline={handleDeclineFriend}
          onRemove={handleRemoveFriend}
          onGift={handleSendGift}
          onBlock={handleBlockFriend}
          onUnblock={handleUnblock}
          onCancelSent={handleCancelSentRequest}
          onInspect={inspect}
        />
      )}

      {/* ==================== FOLLOWERS TAB ==================== */}
      {sub === 'followers' && (
        <FollowersTab
          followers={followers}
          followersLoading={followersLoading}
          followedBackTags={followedBackTags}
          onFollowBack={handleFollowBack}
        />
      )}

      {/* ==================== FOLLOWING TAB ==================== */}
      {sub === 'following' && (
        <FollowingTab
          following={following}
          followingLoading={followingLoading}
          onUnfollow={handleUnfollow}
        />
      )}

      {/* ==================== SEARCH TAB ==================== */}
      {sub === 'search' && (
        <SearchTab
          searchQuery={searchQuery}
          searchCountry={searchCountry}
          countries={countries}
          searchResults={searchResults}
          searchTotal={searchTotal}
        page={searchPage}
        pageSize={searchPageSize}
        onPageChange={(p) => {
          setSearchPage(p);
          fetchSearch(searchQuery, searchCountry, (p - 1) * searchPageSize);
        }}
        onPageSizeChange={(size) => {
          setSearchPageSize(size);
          setSearchPage(1);
          fetchSearch(searchQuery, searchCountry, 0);
        }}
          searchLoading={searchLoading}
          playerUserTag={player.userTag}
          onSearchQueryChange={setSearchQuery}
          onSearchCountryChange={setSearchCountry}
          onSendFriend={handleConnectSearch}
          onInspect={inspect}
          onLoadMore={handleLoadMoreSearch}
        />
      )}

      {/* ==================== RIVALS TAB ==================== */}
      {sub === 'rivals' && (
        <div className="space-y-3">
          <RivalsTab onToast={onToast} onInspectPlayer={onInspectPlayer} />
        </div>
      )}

      {/* ==================== GIFT HISTORY TAB ==================== */}
      {sub === 'gifts' && (
        <GiftsTab
          giftHistory={giftHistory}
          giftHistoryLoading={giftHistoryLoading}
          giftHistoryFilter={giftHistoryFilter}
          onFilterChange={setGiftHistoryFilter}
        />
      )}
    </div>
  );
}

function RivalsTab({ onToast, onInspectPlayer }: { onToast?: ToastFn; onInspectPlayer?: (p: InspectedPlayer) => void }) {
  const [rivals, setRivals] = useState<Array<{ id: string; rivalTag: string; rivalName: string; timesKilledBy: number; timesKilledYou: number; lastEncounterAt: string | null; createdAt: string; country?: string; bankedChips?: number; level?: number }>>([]);
  const [rivalPage, setRivalPage] = useState(1);
  const [rivalPageSize, setRivalPageSize] = useState(25);
  const [loading, setLoading] = useState(true);

  const fetchRivals = useCallback(() => {
    let cancelled = false;
    fetch('/api/rivals')
      .then(r => r.json())
      .then(d => { if (!cancelled) { setRivals(d.rivals ?? []); setLoading(false); } })
      .catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => { const cleanup = fetchRivals(); return cleanup; }, [fetchRivals]);

  async function handleRemove(rival: { rivalTag: string; rivalName: string }) {
    const res = await fetch('/api/rivals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag: rival.rivalTag, action: 'remove' }),
    });
    const data = await res.json();
    if (data.isRival === false) {
      setRivals(prev => prev.filter(r => r.rivalTag !== rival.rivalTag));
      notify(`${rival.rivalName} removed from rivals.`, 'success', onToast);
    }
  }

  async function handleRivalFollowBack(rival: { rivalTag: string; rivalName: string }) {
    try {
      const res = await fetch('/api/player/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: rival.rivalTag }),
      });
      const data = await res.json();
      if (data.following) {
        notify(`Now following ${rival.rivalName}!`, 'success', onToast);
      }
    } catch {
      notify('Failed to follow player.', 'error', onToast);
    }
  }

  if (loading) return <PanelSkeleton count={3} />;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-orange-300 uppercase tracking-wider flex items-center gap-1.5">
          <Crosshair className="w-3.5 h-3.5" /> Your Rivals ({rivals.length})
        </h3>
      </div>
      {rivals.length === 0 ? (
        <div className="p-4 sm:p-6 rounded-xl border border-slate-800 bg-slate-950/60 text-center">
          <Crosshair className="w-7 h-7 sm:w-8 sm:h-8 text-slate-600 mx-auto mb-2" />
          <h4 className="text-xs sm:text-sm font-bold text-white">No Rivals Yet</h4>
          <p className="text-[11px] sm:text-xs text-slate-400 mt-1">Inspect any player and click &quot;Add Rival&quot; to track your nemesis!</p>
        </div>
      ) : (
      <ul className="space-y-2">
        {rivals.slice((rivalPage - 1) * rivalPageSize, rivalPage * rivalPageSize).map((r) => {
          const totalEncounters = r.timesKilledBy + r.timesKilledYou;
          const winRate = totalEncounters > 0 ? Math.round((r.timesKilledBy / totalEncounters) * 100) : 0;
          return (
            <li key={r.id} className="p-2 sm:p-3 rounded-xl border border-orange-500/15 bg-orange-500/5 flex items-center justify-between gap-2 sm:gap-3">
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-lg flex items-center justify-center text-sm sm:text-base shrink-0 bg-orange-500/10 border border-orange-500/30">
                  ⚔️
                </div>
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onInspectPlayer?.({ name: r.rivalName || r.rivalTag, userTag: r.rivalTag, country: r.country || 'US', flag: '', bankedChips: r.bankedChips || 0, level: r.level || 0 })}
                    className="font-bold text-orange-200 text-xs sm:text-sm truncate hover:text-orange-100 transition flex items-center gap-1"
                  >
                    {r.rivalName || r.rivalTag}
                    <ExternalLink className="w-2.5 h-2.5 text-orange-400/50" />
                  </button>
                  <div className="text-[10px] font-mono text-slate-500">#{r.rivalTag}</div>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <div className="flex items-center gap-2 text-[10px] font-mono">
                  <span className="text-emerald-400">W:{r.timesKilledBy}</span>
                  <span className="text-slate-500">/</span>
                  <span className="text-rose-400">L:{r.timesKilledYou}</span>
                </div>
                <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${winRate >= 50 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-rose-500/10 text-rose-400'}`}>{winRate}% WR</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRivalFollowBack(r)}
                    className="text-[9px] text-bronze hover:text-bronze-dark transition flex items-center gap-0.5"
                  >+Friend</button>
                  <button
                    type="button"
                    onClick={() => handleRemove(r)}
                    className="text-[9px] text-slate-500 hover:text-rose-400 transition"
                  >Remove</button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      )}
      <Pagination
        page={rivalPage}
        pageSize={rivalPageSize}
        total={rivals.length}
        onPageChange={setRivalPage}
        onPageSizeChange={(size) => {
          setRivalPageSize(size);
          setRivalPage(1);
        }}
      />
    </div>
  );
}

