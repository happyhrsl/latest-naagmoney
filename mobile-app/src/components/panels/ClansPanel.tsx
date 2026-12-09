// ============================================================================
// ClansPanel.tsx — Viper Clan & Syndicate Guild HQ (native port of the web
// clan-system.tsx host panel).
//
// Tabs (identical labels/order to web): My Clan | Browse Clans | Form
// Syndicate. Inside a clan, My Clan has sub-tabs Overview / Challenges / Wars
// / Stats / Activity Log — every web capability is ported: join requests +
// approvals, roles (promote/demote/kick/transfer, Leader/Co-Leader gating),
// treasury (deposit/withdraw/payout, quick deposits 10/25/50/MAX), clan shop
// (member expansion / XP windfall / war shield), clan wars (declare, escrow,
// 50-kill score card), weekly challenges + claim, activity log, stats,
// settings + disband, invite-by-name/tag, invites, chat feed, leave flow.
//
// All endpoints/methods/bodies mirror the web panel exactly (see handlers).
// ============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import {
  theme, Panel, MicroLabel, GoldButton, GhostButton, GlowBlob, Loading, useStyles, getThemeMode,
} from '@/components/ui';
import { V4, L, R } from './social/_bits';
import {
  ShieldIcon, SearchIcon, PlusIcon, SwordsIcon, SkullIcon, TrendingUpIcon, ScrollTextIcon,
} from '@/lib/icons';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';

import { PublicDossierModal } from '@/components/modals/PublicDossierModal';
import { sansFamily, monoFamily } from '@/lib/fonts';

import { ClanHowItWorks } from './clan/ClanHowItWorks';
import { ClanOverview } from './clan/ClanOverview';
import { ClanChallenges } from './clan/ClanChallenges';
import { ClanWars } from './clan/ClanWars';
import { ClanStatsView } from './clan/ClanStats';
import { ClanActivity } from './clan/ClanActivity';
import { ClanBrowse, type ClanFormState } from './clan/ClanBrowse';
import {
  DEFAULT_EMBLEM, EMBLEM_OPTIONS, RANK_BADGE,
  type ActivityEntry, type ChatMessage, type ClanChallenge, type ClanInfo, type ClanInviteRow,
  type ClanMember, type ClanStats as ClanStatsData, type JoinRequestIncomingRow,
  type JoinRequestOutgoingRow, type MineSubTab, type QuickDeposit, type Tab, type WarInfo,
} from './clan/_types';

// ─── Data shapes ──────────────────────────────────────────────────────────────

interface Notice {
  tone: 'success' | 'info' | 'error';
  text: string;
}

const MAIN_TABS: Array<{ id: Tab; label: string; Icon: typeof ShieldIcon }> = [
  { id: 'mine', label: 'My Clan', Icon: ShieldIcon },
  { id: 'browse', label: 'Browse Clans', Icon: SearchIcon },
  { id: 'form', label: 'Form Syndicate', Icon: PlusIcon },
];

// Sub-tab icons mirror the web strip exactly (web clan-system.tsx): Overview
// Shield · Challenges Swords · Wars Skull · Stats TrendingUp · Activity ScrollText.
const SUB_TABS: Array<{ id: MineSubTab; label: string; Icon: typeof ShieldIcon }> = [
  { id: 'overview', label: 'Overview', Icon: ShieldIcon },
  { id: 'challenges', label: 'Challenges', Icon: SwordsIcon },
  { id: 'wars', label: 'Wars', Icon: SkullIcon },
  { id: 'stats', label: 'Stats', Icon: TrendingUpIcon },
  { id: 'activity', label: 'Activity Log', Icon: ScrollTextIcon },
];

// Web pending/claimable dots use Tailwind animate-pulse — native equivalent is
// an opacity loop 1 → 0.4 → 1 (~1.2s cycle).
function PulsingDot({ style }: { style?: ViewStyle }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.4, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(opacity, { toValue: 1, duration: 600, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return <Animated.View style={[{ width: 6, height: 6, borderRadius: 3 }, style, { opacity }]} />;
}

const INPUT = {
  backgroundColor: theme.cardAlt, // web bg-slate-950
  borderWidth: 1,
  borderColor: theme.border, // web border-slate-800
  borderRadius: 8, // web rounded-lg
  paddingHorizontal: 12, // web px-3
  paddingVertical: 8, // web py-2
  color: theme.foreground,
  fontSize: 12, // web text-xs
} as const;

export function ClansPanel() {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  const { player, refresh } = useAuth();
  const clanTag = player?.clanTag ?? null;
  const isLeader = player?.clanRank === 'Leader';
  const isCoLeader = player?.clanRank === 'Co-Leader';
  const canManage = isLeader || isCoLeader;

  const aliveRef = useRef(true);
  useEffect(() => () => { aliveRef.current = false; }, []);

  // Tab state (web: tab + mineSub)
  const [tab, setTab] = useState<Tab>('mine');
  const [mineSub, setMineSub] = useState<MineSubTab>('overview');
  const [notice, setNotice] = useState<Notice | null>(null);

  // Shared data
  const [clans, setClans] = useState<ClanInfo[]>([]);
  const [clansLoading, setClansLoading] = useState(false);
  const [members, setMembers] = useState<ClanMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [activities, setActivities] = useState<ActivityEntry[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [challenges, setChallenges] = useState<ClanChallenge[]>([]);
  const [challengesLoading, setChallengesLoading] = useState(false);
  const [clanStats, setClanStats] = useState<ClanStatsData | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [activeWar, setActiveWar] = useState<WarInfo | null>(null);
  const [warLoading, setWarLoading] = useState(false);
  const [invites, setInvites] = useState<ClanInviteRow[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [joinIncoming, setJoinIncoming] = useState<JoinRequestIncomingRow[]>([]);
  const [joinOutgoing, setJoinOutgoing] = useState<JoinRequestOutgoingRow[]>([]);

  // Treasury / chat inputs (web: depositAmount / broadcast)
  const [depositAmount, setDepositAmount] = useState('');
  const [broadcast, setBroadcast] = useState('');

  // Wars inputs
  const [warWager, setWarWager] = useState('');
  const [warSearch, setWarSearch] = useState('');

  // Browse + form
  const [search, setSearch] = useState('');
  const [formState, setFormState] = useState<ClanFormState>({
    name: '',
    tag: '',
    motto: '',
    emblem: DEFAULT_EMBLEM,
    description: '',
  });
  const [formBusy, setFormBusy] = useState(false);

  // Mutation busy key (web actionBusy: 'join-XXX' | 'joinreq-…' | 'deposit' | …)
  const [actionBusy, setActionBusy] = useState('');

  // Settings modal (Leader only)
  const [showSettings, setShowSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState({ name: '', description: '', emblem: DEFAULT_EMBLEM });
  const [settingsBusy, setSettingsBusy] = useState(false);

  // Confirm modals (native replacement for window.confirm)
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const [disbandOpen, setDisbandOpen] = useState(false);
  const [transferTarget, setTransferTarget] = useState<{ userTag: string; name: string } | null>(null);
  // Roster "Inspect" tap → full public dossier (web parity: the clan roster's
  // Inspect opens the shared player dossier, not an admin surface).
  const [dossierTag, setDossierTag] = useState<string | null>(null);

  const errText = (e: unknown, fallback: string): string => {
    const msg = (e as Error)?.message;
    return msg && msg.length > 0 ? msg : fallback;
  };

  // ─── Fetchers (same paths + response handling as web) ──────────────────────

  const fetchClans = useCallback(async () => {
    setClansLoading(true);
    try {
      const data = await apiJson<{ clans?: ClanInfo[] }>('/api/clans/list');
      if (!aliveRef.current) return;
      setClans(Array.isArray(data.clans) ? data.clans : []);
    } catch {
      if (aliveRef.current) setClans([]);
    } finally {
      if (aliveRef.current) setClansLoading(false);
    }
  }, []);

  const fetchMembers = useCallback(async (tag: string) => {
    setMembersLoading(true);
    try {
      const data = await apiJson<{ members?: ClanMember[] }>(`/api/clans/members?tag=${encodeURIComponent(tag)}`);
      if (!aliveRef.current) return;
      setMembers(Array.isArray(data.members) ? data.members : []);
    } catch {
      if (aliveRef.current) setMembers([]);
    } finally {
      if (aliveRef.current) setMembersLoading(false);
    }
  }, []);

  const fetchChat = useCallback(async (tag: string) => {
    setChatLoading(true);
    try {
      const data = await apiJson<{ messages?: ChatMessage[] }>(`/api/clans/chat?tag=${encodeURIComponent(tag)}`);
      if (!aliveRef.current) return;
      setChatMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch {
      if (aliveRef.current) setChatMessages([]);
    } finally {
      if (aliveRef.current) setChatLoading(false);
    }
  }, []);

  const fetchActivities = useCallback(async (tag: string) => {
    setActivitiesLoading(true);
    try {
      const data = await apiJson<{ activities?: ActivityEntry[] }>(`/api/clans/activity?tag=${encodeURIComponent(tag)}`);
      if (!aliveRef.current) return;
      setActivities(Array.isArray(data.activities) ? data.activities : []);
    } catch {
      if (aliveRef.current) setActivities([]);
    } finally {
      if (aliveRef.current) setActivitiesLoading(false);
    }
  }, []);

  const fetchChallenges = useCallback(async (tag: string) => {
    setChallengesLoading(true);
    try {
      const data = await apiJson<{ challenges?: ClanChallenge[] }>(`/api/clans/challenges?tag=${encodeURIComponent(tag)}`);
      if (!aliveRef.current) return;
      setChallenges(Array.isArray(data.challenges) ? data.challenges : []);
    } catch {
      if (aliveRef.current) setChallenges([]);
    } finally {
      if (aliveRef.current) setChallengesLoading(false);
    }
  }, []);

  const fetchStats = useCallback(async (tag: string) => {
    setStatsLoading(true);
    try {
      const data = await apiJson<ClanStatsData>(`/api/clans/stats?tag=${encodeURIComponent(tag)}`);
      if (!aliveRef.current) return;
      setClanStats(data);
    } catch {
      /* web keeps the previous stats on failure */
    } finally {
      if (aliveRef.current) setStatsLoading(false);
    }
  }, []);

  const fetchWar = useCallback(async (tag: string) => {
    setWarLoading(true);
    try {
      const data = await apiJson<{ war: WarInfo | null }>(`/api/clans/war?tag=${encodeURIComponent(tag)}`);
      if (!aliveRef.current) return;
      setActiveWar(data.war);
    } catch {
      if (aliveRef.current) setActiveWar(null);
    } finally {
      if (aliveRef.current) setWarLoading(false);
    }
  }, []);

  const fetchInvites = useCallback(async () => {
    setInvitesLoading(true);
    try {
      const data = await apiJson<{ invites?: ClanInviteRow[] }>('/api/clans/invites');
      if (!aliveRef.current) return;
      setInvites(Array.isArray(data.invites) ? data.invites : []);
    } catch {
      if (aliveRef.current) setInvites([]);
    } finally {
      if (aliveRef.current) setInvitesLoading(false);
    }
  }, []);

  const fetchJoinRequests = useCallback(async () => {
    try {
      const data = await apiJson<{ incoming?: JoinRequestIncomingRow[]; outgoing?: JoinRequestOutgoingRow[] }>(
        '/api/clans/join-requests',
      );
      if (!aliveRef.current) return;
      setJoinIncoming(Array.isArray(data.incoming) ? data.incoming : []);
      setJoinOutgoing(Array.isArray(data.outgoing) ? data.outgoing : []);
    } catch {
      if (aliveRef.current) {
        setJoinIncoming([]);
        setJoinOutgoing([]);
      }
    }
  }, []);

  // ─── Data-loading effects (web timing preserved) ────────────────────────────

  // Clan list on mount + on every Browse switch
  useEffect(() => {
    void fetchClans();
  }, [fetchClans]);

  useEffect(() => {
    if (tab === 'browse') void fetchClans();
  }, [tab, fetchClans]);

  // Full clan data refresh whenever the player's clan changes
  useEffect(() => {
    if (!clanTag) return;
    const tag = clanTag;
    void fetchChat(tag);
    void fetchMembers(tag);
    void fetchActivities(tag);
    void fetchChallenges(tag);
    void fetchStats(tag);
    void fetchWar(tag);
  }, [clanTag, fetchChat, fetchMembers, fetchActivities, fetchChallenges, fetchStats, fetchWar]);

  // Pending syndicate invites matter while clanless — clear once you join one.
  // Join requests: outgoing matter while clanless, incoming for Leader/Co-Leader.
  useEffect(() => {
    if (!player) return;
    if (!clanTag) void fetchInvites();
    else setInvites([]);
    void fetchJoinRequests();
  }, [player, clanTag, fetchInvites, fetchJoinRequests]);

  // ─── Derived values (web formulas) ──────────────────────────────────────────

  const myClanInfo = clans.find((c) => c.tag === clanTag) ?? null;
  const xpNeeded = (myClanInfo?.level || 1) * 1000;
  const xpProgress = myClanInfo ? Math.min(100, Math.floor(((myClanInfo.xp || 0) / xpNeeded) * 100)) : 0;

  const filteredClans = useMemo(() => {
    if (!search.trim()) return clans;
    const q = search.toLowerCase();
    return clans.filter((c) => c.name.toLowerCase().includes(q) || c.tag.toLowerCase().includes(q));
  }, [clans, search]);

  const quickDeposits = useMemo<QuickDeposit[]>(() => {
    const bal = player?.bankedChips || 0;
    return [
      { label: '10%', value: Math.floor(bal * 0.1) },
      { label: '25%', value: Math.floor(bal * 0.25) },
      { label: '50%', value: Math.floor(bal * 0.5) },
      { label: 'MAX', value: bal },
    ];
  }, [player?.bankedChips]);

  if (!player) return <Loading label="LOADING SYNDICATES…" />;

  // ─── Handlers (bodies mirror web exactly) ───────────────────────────────────

  function switchTab(next: Tab) {
    if (next === tab) return;
    playSfx('click');
    haptic('tickOn');
    setTab(next);
  }

  function switchMineSub(next: MineSubTab) {
    if (next === mineSub) return;
    playSfx('click');
    haptic('tickOn');
    setMineSub(next);
  }

  async function handleJoinClan(tag: string, clanName: string) {
    if (clanTag) { setNotice({ tone: 'error', text: 'Already in a clan!' }); return; }
    setActionBusy(`join-${tag}`);
    try {
      await apiJson('/api/clans/join', { method: 'POST', body: JSON.stringify({ tag }) });
      haptic('cash');
      setNotice({ tone: 'success', text: `Request sent to ${clanName} [${tag}]! The Leader or Co-Leader will review it.` });
      void fetchJoinRequests();
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to send request.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handleCancelJoinRequest(reqClanTag: string, clanName: string) {
    const req = joinOutgoing.find((r) => r.clanTag === reqClanTag);
    if (!req) return;
    setActionBusy(`join-${reqClanTag}`);
    try {
      await apiJson('/api/clans/join-requests', { method: 'DELETE', body: JSON.stringify({ requestId: req.id }) });
      setNotice({ tone: 'info', text: `Join request to ${clanName} cancelled.` });
      void fetchJoinRequests();
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to cancel.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handleRespondJoinRequest(requestId: string, action: 'accept' | 'decline', requesterName: string) {
    if (!clanTag) return;
    setActionBusy(`joinreq-${requestId}`);
    try {
      await apiJson('/api/clans/join-requests/respond', { method: 'POST', body: JSON.stringify({ requestId, action }) });
      if (action === 'accept') {
        setNotice({ tone: 'success', text: `${requesterName} joined the syndicate!` });
        haptic('cash');
        void fetchMembers(clanTag); void fetchClans(); void fetchActivities(clanTag); void fetchStats(clanTag);
      } else {
        setNotice({ tone: 'info', text: `Rejected ${requesterName}'s join request.` });
        void fetchActivities(clanTag);
      }
      void fetchJoinRequests();
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to respond.') });
      void fetchJoinRequests();
    } finally {
      setActionBusy('');
    }
  }

  async function handleLeaveClan() {
    if (!clanTag) return;
    setLeaveBusy(true);
    setLeaveError(null);
    try {
      await apiJson('/api/clans/leave', { method: 'POST' });
      setNotice({ tone: 'info', text: `Left ${myClanInfo?.name || clanTag}.` });
      setLeaveOpen(false);
      setChatMessages([]); setMembers([]); setActivities([]); setChallenges([]);
      await refresh();
      void fetchClans();
    } catch (e) {
      setLeaveError(errText(e, 'Failed to leave.'));
    } finally {
      setLeaveBusy(false);
    }
  }

  async function handleDeposit(amt?: number) {
    const val = amt ?? parseInt(depositAmount, 10);
    if (!val || val <= 0) { setNotice({ tone: 'error', text: 'Enter a valid amount.' }); return; }
    if (!player || val > player.bankedChips) { setNotice({ tone: 'error', text: 'Insufficient chips.' }); return; }
    if (!clanTag) { setNotice({ tone: 'error', text: 'Join a clan first.' }); return; }
    setActionBusy('deposit');
    try {
      await apiJson('/api/clans/deposit', { method: 'POST', body: JSON.stringify({ tag: clanTag, amount: val }) });
      setNotice({ tone: 'success', text: `Deposited ${val.toLocaleString()}c!` });
      setDepositAmount('');
      haptic('cash');
      playSfx('cash');
      await refresh(); void fetchClans(); void fetchChallenges(clanTag); void fetchActivities(clanTag); void fetchStats(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to deposit.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handleWithdraw() {
    const val = parseInt(depositAmount, 10);
    if (!val || val <= 0) { setNotice({ tone: 'error', text: 'Enter a valid amount.' }); return; }
    if (!clanTag) return;
    setActionBusy('withdraw');
    try {
      await apiJson('/api/clans/withdraw', { method: 'POST', body: JSON.stringify({ tag: clanTag, amount: val }) });
      setNotice({ tone: 'success', text: `Withdrew ${val.toLocaleString()}c!` });
      setDepositAmount('');
      haptic('cash');
      playSfx('cash');
      await refresh(); void fetchClans(); void fetchMembers(clanTag); void fetchActivities(clanTag); void fetchStats(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to withdraw.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handlePayout(targetUserTag: string) {
    const val = parseInt(depositAmount, 10);
    if (!val || val <= 0) { setNotice({ tone: 'error', text: 'Enter a valid amount.' }); return; }
    if (!clanTag) return;
    setActionBusy('payout');
    try {
      await apiJson('/api/clans/payout', { method: 'POST', body: JSON.stringify({ tag: clanTag, targetUserTag, amount: val }) });
      setNotice({ tone: 'success', text: `Distributed ${val.toLocaleString()}c!` });
      setDepositAmount('');
      haptic('cash');
      playSfx('cash');
      await refresh(); void fetchClans(); void fetchMembers(clanTag); void fetchActivities(clanTag); void fetchStats(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Payout failed.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handleShopPurchase(itemId: string) {
    if (!clanTag) return;
    setActionBusy('shop');
    try {
      const data = await apiJson<{ effect?: string }>('/api/clans/shop', {
        method: 'POST',
        body: JSON.stringify({ tag: clanTag, itemId }),
      });
      setNotice({ tone: 'success', text: data?.effect || 'Purchased!' });
      haptic('cash');
      playSfx('cash');
      await refresh(); void fetchClans(); void fetchMembers(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Purchase failed.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handleDeclareWar(targetTag: string) {
    if (!clanTag) return;
    const wager = Math.floor(Number(warWager) || 0);
    if (wager < 1000) { setNotice({ tone: 'error', text: 'Minimum wager is 1,000c.' }); return; }
    setActionBusy('war');
    try {
      const data = await apiJson<{ totalPot?: number }>('/api/clans/war/declare', {
        method: 'POST',
        body: JSON.stringify({ tag: clanTag, targetTag, wager }),
      });
      setNotice({ tone: 'success', text: `War declared! Pot: ${data.totalPot?.toLocaleString()}c` });
      haptic('cash');
      setWarWager(''); setWarSearch('');
      await refresh(); void fetchClans(); void fetchWar(clanTag); void fetchActivities(clanTag);
    } catch (e) {
      const msg = errText(e, 'War declaration failed.');
      // Web special-cases TARGET_SHIELDED — the server error for it surfaces here.
      setNotice({
        tone: 'error',
        text: msg === 'TARGET_SHIELDED' ? 'Target clan has an active War Shield!' : msg,
      });
    } finally {
      setActionBusy('');
    }
  }

  async function handleBroadcast() {
    if (!broadcast.trim() || !clanTag) return;
    setActionBusy('broadcast');
    try {
      await apiJson('/api/clans/chat', { method: 'POST', body: JSON.stringify({ tag: clanTag, message: broadcast.trim() }) });
      setNotice({ tone: 'success', text: 'Message sent!' });
      setBroadcast('');
      void fetchChat(clanTag); void fetchChallenges(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handleFormSubmit() {
    if (!formState.name.trim() || !formState.tag.trim()) { setNotice({ tone: 'error', text: 'Name and Tag required.' }); return; }
    if (clanTag) { setNotice({ tone: 'error', text: 'Leave your clan first.' }); return; }
    setFormBusy(true);
    try {
      const data = await apiJson<{ clanTag?: string }>('/api/clans/create', {
        method: 'POST',
        body: JSON.stringify({
          tag: formState.tag,
          name: formState.name,
          emblem: formState.emblem,
          description: formState.motto || formState.description,
        }),
      });
      setNotice({ tone: 'success', text: `Syndicate "${formState.name}" [${data.clanTag}] formed!` });
      haptic('cash');
      playSfx('cash');
      setFormState({ name: '', tag: '', motto: '', emblem: DEFAULT_EMBLEM, description: '' });
      setTab('mine');
      await refresh(); void fetchClans();
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed.') });
    } finally {
      setFormBusy(false);
    }
  }

  async function handleRoleAction(targetTag: string, action: 'promote' | 'demote', targetName: string) {
    if (!clanTag) return;
    setActionBusy(action);
    try {
      await apiJson('/api/clans/role', { method: 'POST', body: JSON.stringify({ targetTag, action }) });
      setNotice({ tone: 'success', text: `${targetName} ${action}d!` });
      void fetchMembers(clanTag); void fetchActivities(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, `Failed to ${action}.`) });
    } finally {
      setActionBusy('');
    }
  }

  async function handleKickMember(targetTag: string, targetName: string) {
    if (!clanTag) return;
    setActionBusy('kick');
    try {
      await apiJson('/api/clans/kick', { method: 'POST', body: JSON.stringify({ targetTag }) });
      setNotice({ tone: 'info', text: `${targetName} was kicked.` });
      void fetchMembers(clanTag); void fetchActivities(clanTag); void fetchClans(); void fetchStats(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to kick.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handleClaimChallenge(challengeId: string) {
    if (!clanTag) return;
    setActionBusy('claim');
    try {
      await apiJson('/api/clans/challenges', { method: 'POST', body: JSON.stringify({ tag: clanTag, challengeId }) });
      setNotice({ tone: 'success', text: 'Challenge reward claimed!' });
      haptic('cash');
      void fetchChallenges(clanTag); void fetchClans(); void fetchActivities(clanTag); void fetchStats(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed.') });
    } finally {
      setActionBusy('');
    }
  }

  function openSettings() {
    setSettingsForm({
      name: myClanInfo?.name || '',
      description: myClanInfo?.description || '',
      emblem: myClanInfo?.emblem || DEFAULT_EMBLEM,
    });
    setShowSettings(true);
  }

  async function handleDisbandClan() {
    if (!clanTag) return;
    setActionBusy('disband');
    try {
      const data = await apiJson<{ warsCancelled?: number }>('/api/clans/disband', { method: 'POST' });
      setNotice(
        (data?.warsCancelled || 0) > 0
          ? {
              tone: 'info',
              text: `Syndicate [${clanTag}] disbanded — ${data.warsCancelled} active war cancelled, your escrowed wager was refunded to your bank.`,
            }
          : { tone: 'info', text: `Syndicate [${clanTag}] has been disbanded.` },
      );
      setDisbandOpen(false);
      setShowSettings(false);
      setChatMessages([]); setMembers([]); setActivities([]); setChallenges([]); setClanStats(null);
      await refresh(); void fetchClans();
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to disband.') });
    } finally {
      setActionBusy('');
    }
  }

  async function handleTransferLeadership(targetTag: string, targetName: string) {
    if (!clanTag) return;
    setActionBusy('transfer');
    try {
      await apiJson('/api/clans/transfer', { method: 'POST', body: JSON.stringify({ targetTag }) });
      setNotice({ tone: 'success', text: `Leadership transferred to ${targetName}!` });
      setTransferTarget(null);
      await refresh(); void fetchMembers(clanTag); void fetchActivities(clanTag); void fetchClans();
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to transfer.') });
      setTransferTarget(null);
    } finally {
      setActionBusy('');
    }
  }

  async function handleSaveSettings() {
    if (!clanTag) return;
    setSettingsBusy(true);
    try {
      const body: Record<string, string> = { tag: clanTag };
      if (settingsForm.name.trim().length >= 3) body.name = settingsForm.name.trim();
      body.description = settingsForm.description;
      body.emblem = settingsForm.emblem;
      await apiJson('/api/clans/settings', { method: 'POST', body: JSON.stringify(body) });
      setNotice({ tone: 'success', text: 'Clan settings updated!' });
      setShowSettings(false);
      await refresh(); void fetchClans(); void fetchActivities(clanTag);
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed.') });
    } finally {
      setSettingsBusy(false);
    }
  }

  async function handleInvitePlayer(userTag: string): Promise<boolean> {
    if (!clanTag) return false;
    setActionBusy('invite');
    try {
      const data = await apiJson<{ inviteeName?: string }>('/api/clans/invite', {
        method: 'POST',
        body: JSON.stringify({ userTag }),
      });
      setNotice({ tone: 'success', text: `Invite sent to ${data.inviteeName || userTag}!` });
      void fetchActivities(clanTag);
      return true;
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to send invite.') });
      return false;
    } finally {
      setActionBusy('');
    }
  }

  async function handleRespondInvite(invite: ClanInviteRow, action: 'accept' | 'decline') {
    setActionBusy(`invite-${invite.id}`);
    try {
      const data = await apiJson<{ clanName?: string }>('/api/clans/invites/respond', {
        method: 'POST',
        body: JSON.stringify({ inviteId: invite.id, action }),
      });
      if (action === 'accept') {
        setNotice({ tone: 'success', text: `Welcome to ${data.clanName || invite.clanName} [${invite.clanTag}]!` });
        haptic('cash');
        playSfx('cash');
        await refresh(); // player.clanTag updates → clan data effect takes over
        void fetchClans();
      } else {
        setNotice({ tone: 'info', text: `Declined the invite from ${invite.clanName}.` });
        void fetchInvites();
      }
    } catch (e) {
      setNotice({ tone: 'error', text: errText(e, 'Failed to respond.') });
      void fetchInvites();
    } finally {
      setActionBusy('');
    }
  }

  // ─── Shared render bits ─────────────────────────────────────────────────────

  const renderNotice = () => {
    if (!notice) return null;
    const border =
      notice.tone === 'success'
        ? 'rgba(34,197,94,0.35)'
        : notice.tone === 'error'
          ? 'rgba(239,68,68,0.35)'
          : theme.border;
    const color =
      notice.tone === 'success' ? theme.success : notice.tone === 'error' ? theme.danger : theme.mutedForeground;
    return (
      <View style={[styles.notice, { borderColor: border }]}>
        <Text style={[styles.noticeText, { color }]}>{notice.text}</Text>
      </View>
    );
  };

  const renderInvites = () => {
    if (invitesLoading) return <Loading label="LOADING INVITES…" />;
    if (invites.length === 0) return null;
    return (
      <Panel style={styles.inviteBanner}>
        {/* Web invite header: h3 text-sm font-bold text-white "Syndicate Invites (N)" */}
        <Text style={styles.inviteTitle}>Syndicate Invites ({invites.length})</Text>
        {invites.map((inv) => (
          <View key={inv.id} style={styles.inviteRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
              {/* Web row leads with the clan emblem emoji (spec:755) */}
              {inv.clanEmblem ? <Text style={styles.inviteEmblem}>{inv.clanEmblem}</Text> : null}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.inviteName}>
                  {inv.clanName} <Text style={styles.inviteTag}>[{inv.clanTag}]</Text>
                </Text>
                <Text style={styles.inviteMeta}>
                  Lvl {inv.clanLevel} · {inv.memberCount}/{inv.maxMembers} members · invited by {inv.invitedByName}
                </Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {/* Web accept: bg-emerald-600 text-white, label "Accept" */}
              <GhostButton
                label={actionBusy === `invite-${inv.id}` ? '…' : 'Accept'}
                style={styles.acceptBtn}
                disabled={actionBusy !== ''}
                onPress={() => void handleRespondInvite(inv, 'accept')}
              />
              <GhostButton
                label="Decline"
                style={styles.smallGhost}
                onPress={() => { if (actionBusy === '') void handleRespondInvite(inv, 'decline'); }}
              />
            </View>
          </View>
        ))}
      </Panel>
    );
  };

  const rankBadgeStyle = RANK_BADGE[player.clanRank || 'Viper'] || RANK_BADGE.Viper;

  const renderClanHeader = () => (
    <Panel>
      <View style={styles.clanHeadRow}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={styles.clanEmblemBig}>{myClanInfo?.emblem || '🐍'}</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={styles.clanNameRow}>
              <Text style={styles.clanName} numberOfLines={1}>{myClanInfo?.name || clanTag}</Text>
              <Text style={styles.clanTagBadge}>[{clanTag}]</Text>
              {player.clanRank ? (
                <View style={[styles.rankBadge, { backgroundColor: rankBadgeStyle.bg, borderColor: rankBadgeStyle.border }]}>
                  <Text style={[styles.rankBadgeText, { color: rankBadgeStyle.fg }]}>{player.clanRank}</Text>
                </View>
              ) : null}
            </View>
            {/* NO numberOfLines — the web clan-overview description <p> has
                no line-clamp; free text must show in full. */}
            {myClanInfo?.description ? (
              <Text style={styles.clanDesc}>&quot;{myClanInfo.description}&quot;</Text>
            ) : null}
          </View>
        </View>
        <View style={{ gap: 6 }}>
          {/* C1 — header buttons drop the emoji prefixes (web :604-608). */}
          {isLeader ? <GhostButton label="Settings" style={styles.headBtn} onPress={openSettings} /> : null}
          {/* Web Leave: neutral bg-slate-950 text-slate-300 base — rose shows only
              on hover/press (hover:bg-rose-950/40 hover:text-rose-400). */}
          <Pressable
            accessibilityRole="button"
            disabled={actionBusy === 'leave'}
            onPress={() => setLeaveOpen(true)}
            style={({ pressed }) => [
              styles.headBtn,
              styles.leaveBtn,
              pressed && styles.leaveBtnPressed,
            ]}
          >
            {({ pressed }) => (
              <Text style={[styles.leaveBtnText, { color: pressed ? theme.rose400 : theme.slate300 }]}>
                {actionBusy === 'leave' ? 'LEAVING…' : 'Leave'}
              </Text>
            )}
          </Pressable>
        </View>
      </View>
    </Panel>
  );

  // Web stats row: grid grid-cols-2 sm:grid-cols-5 — mobile shows 2 tiles per
  // row (rank/members, level/treasury, deposited half-width).
  const renderStatsRow = () => (
    <View style={{ gap: 8 }}>
      <View style={styles.statGrid}>
        <View style={styles.statTile}>
          <MicroLabel>YOUR RANK</MicroLabel>
          <Text style={styles.statValue}>{player.clanRank || 'Viper'}</Text>
        </View>
        <View style={styles.statTile}>
          <MicroLabel>MEMBERS</MicroLabel>
          <Text style={styles.statValue}>
            {myClanInfo?.memberCount || '?'} / {myClanInfo?.maxMembers || 30}
          </Text>
          {clanStats && clanStats.onlineCount > 0 ? (
            <Text style={styles.onlineLine}>● {clanStats.onlineCount} online</Text>
          ) : null}
        </View>
      </View>
      <View style={styles.statGrid}>
        <View style={styles.statTile}>
          <MicroLabel>CLAN LEVEL</MicroLabel>
          <Text style={[styles.statValue, { color: theme.amber400 }]}>Lvl {myClanInfo?.level || 1}</Text>
          <View style={styles.xpTrack}>
            {/* Web XP fill: bg-gradient-to-r from-amber-500 to-amber-300 */}
            <LinearGradient
              style={[styles.xpFill, { width: `${xpProgress}%` }]}
              colors={['#F59E0B', theme.amber300]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
            />
          </View>
          <Text style={styles.xpMeta}>{myClanInfo?.xp || 0}/{xpNeeded} XP</Text>
        </View>
        <View style={styles.statTile}>
          <MicroLabel>TREASURY</MicroLabel>
          <Text style={[styles.statValue, { color: theme.emerald400 }]}>{(myClanInfo?.bankedChips || 0).toLocaleString()}c</Text>
        </View>
      </View>
      <View style={styles.statGrid}>
        <View style={[styles.statTile, styles.statTileHalf]}>
          <MicroLabel>TOTAL DEPOSITED</MicroLabel>
          <Text style={[styles.statValue, { color: 'rgba(52,211,153,0.7)' }]}>
            {(myClanInfo?.totalDeposited || 0).toLocaleString()}c
          </Text>
        </View>
      </View>
    </View>
  );

  const renderSubTabs = () => {
    const challengesReady = challenges.some((c) => c.progress >= c.target && !c.claimed);
    const joinPending = canManage && joinIncoming.length > 0;
    return (
      <View style={styles.subTabStrip}>
        {SUB_TABS.map((t) => (
          <Pressable
            key={t.id}
            style={({ pressed }) => [
              styles.subTabBtn,
              mineSub === t.id && styles.subTabBtnActive,
              pressed && styles.pressed,
            ]}
            onPress={() => switchMineSub(t.id)}
          >
            <t.Icon size={12} color={mineSub === t.id ? theme.primary : theme.slate500} />
            <Text style={[styles.subTabText, mineSub === t.id && styles.subTabTextActive]}>{t.label}</Text>
            {/* Web dots pulse via Tailwind animate-pulse (spec:765) */}
            {t.id === 'challenges' && challengesReady ? <PulsingDot style={styles.dotAmber} /> : null}
            {t.id === 'overview' && joinPending ? <PulsingDot style={styles.dotRose} /> : null}
          </Pressable>
        ))}
      </View>
    );
  };

  // ─── MY CLAN (in a clan) ────────────────────────────────────────────────────

  const renderMine = () => {
    if (!clanTag) {
      // Web clanless view (clan-system.tsx:530-581): HowSyndicatesWork in an
      // mb-4 wrapper → invites card (mb-4) → empty card p-5 rounded-2xl
      // border-slate-800 bg-slate-950/60 text-center max-w-md mx-auto with
      // Shield w-8 h-8 slate-600 mx-auto mb-3 + h3 + p mt-2 mb-4 + buttons
      // px-2.5 py-1.5 rounded-lg text-[11px] gap-2.
      return (
        <View>
          <View style={styles.hiwWrap}>
            <ClanHowItWorks />
          </View>
          {renderInvites()}
          <View style={[styles.emptyCard, light ? styles.emptyCardLight : styles.emptyCardDark]}>
            <ShieldIcon size={32} color={light ? theme.slate600 : V4.slate600} style={styles.emptyIcon} />
            <Text style={[styles.emptyTitle, { color: light ? L.ink : V4.white }]}>
              You are not in a Viper Clan
            </Text>
            <Text style={[styles.emptyHint, light ? styles.emptyHintLight : styles.emptyHintDark]}>
              Join an existing clan or form your own syndicate — invite requests from clans will appear here!
            </Text>
            <View style={styles.emptyBtnRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.emptyGoldBtn,
                  light ? styles.emptyGoldBtnLight : styles.emptyGoldBtnDark,
                  pressed && styles.pressed,
                ]}
                onPress={() => switchTab('browse')}
              >
                <Text style={[styles.emptyGoldBtnText, light ? styles.emptyGoldBtnTextLight : styles.emptyGoldBtnTextDark]}>
                  Browse Clans
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.emptyGhostBtn,
                  light ? styles.emptyGhostBtnLight : styles.emptyGhostBtnDark,
                  pressed && styles.pressed,
                ]}
                onPress={() => switchTab('form')}
              >
                <Text style={[styles.emptyGhostBtnText, light ? styles.emptyGhostBtnTextLight : styles.emptyGhostBtnTextDark]}>
                  Form Syndicate
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      );
    }
    return (
      <View style={{ gap: 10 }}>
        {renderClanHeader()}
        {renderStatsRow()}
        {renderSubTabs()}
        {mineSub === 'overview' ? (
          <ClanOverview
            isLeader={isLeader}
            canManage={canManage}
            myClanInfo={myClanInfo}
            clanStats={clanStats}
            xpProgress={xpProgress}
            xpNeeded={xpNeeded}
            members={members}
            membersLoading={membersLoading}
            chatMessages={chatMessages}
            chatLoading={chatLoading}
            challenges={challenges}
            depositAmount={depositAmount}
            broadcast={broadcast}
            quickDeposits={quickDeposits}
            actionBusy={actionBusy}
            onDepositAmountChange={setDepositAmount}
            onBroadcastChange={setBroadcast}
            onDeposit={(amt) => void handleDeposit(amt)}
            onWithdraw={() => void handleWithdraw()}
            onBroadcast={() => void handleBroadcast()}
            onShopPurchase={(itemId) => void handleShopPurchase(itemId)}
            onPromote={(t, n) => void handleRoleAction(t, 'promote', n)}
            onDemote={(t, n) => void handleRoleAction(t, 'demote', n)}
            onKick={(t, n) => void handleKickMember(t, n)}
            onTransfer={(t, n) => setTransferTarget({ userTag: t, name: n })}
            onPayout={(t) => void handlePayout(t)}
            onInvite={handleInvitePlayer}
            joinRequests={joinIncoming}
            onRespondJoinRequest={(id, action, name) => void handleRespondJoinRequest(id, action, name)}
            onInspect={(m) => {
              haptic('tickOn');
              setDossierTag(m.userTag);
            }}
            onSetMineSub={switchMineSub}
            playerUserTag={player.userTag}
          />
        ) : null}
        {mineSub === 'challenges' ? (
          <ClanChallenges
            challenges={challenges}
            challengesLoading={challengesLoading}
            canManage={canManage}
            actionBusy={actionBusy}
            onClaim={(id) => void handleClaimChallenge(id)}
          />
        ) : null}
        {mineSub === 'wars' ? (
          <ClanWars
            playerClanTag={clanTag}
            isLeader={isLeader}
            clans={clans}
            activeWar={activeWar}
            warLoading={warLoading}
            warSearch={warSearch}
            warWager={warWager}
            actionBusy={actionBusy}
            onWarSearchChange={(v) => setWarSearch(v.toUpperCase())}
            onWarWagerChange={setWarWager}
            onDeclareWar={(targetTag) => void handleDeclareWar(targetTag)}
          />
        ) : null}
        {mineSub === 'stats' ? <ClanStatsView clanStats={clanStats} statsLoading={statsLoading} /> : null}
        {mineSub === 'activity' ? <ClanActivity activities={activities} activitiesLoading={activitiesLoading} /> : null}
      </View>
    );
  };

  // ─── Modals ─────────────────────────────────────────────────────────────────

  const renderModals = () => (
    <>
      {/* Leave syndicate — confirm modal (preserved native flow) */}
      <Modal visible={leaveOpen} transparent animationType="fade" onRequestClose={() => setLeaveOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>LEAVE {clanTag?.toUpperCase()}?</Text>
            <Text style={styles.modalBody}>
              You will lose your syndicate rank and stop contributing to the treasury. This cannot be undone.
            </Text>
            {leaveError ? <Text style={styles.modalError}>{leaveError}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <GhostButton label="CANCEL" style={{ flex: 1 }} onPress={() => setLeaveOpen(false)} />
              <GhostButton
                label={leaveBusy ? 'LEAVING…' : 'CONFIRM LEAVE'}
                style={[styles.dangerGhost, { flex: 1 }]}
                onPress={() => { if (!leaveBusy) void handleLeaveClan(); }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Clan settings (Leader only) */}
      <Modal visible={showSettings} transparent animationType="fade" onRequestClose={() => setShowSettings(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setShowSettings(false)}>
          <Pressable style={styles.modalCard} onPress={undefined}>
            <Text style={styles.modalTitle}>⚙️ Clan Settings</Text>
            <View style={{ gap: 3 }}>
              <MicroLabel>SYNDICATE NAME</MicroLabel>
              <TextInput
                style={INPUT}
                value={settingsForm.name}
                onChangeText={(v) => setSettingsForm((f) => ({ ...f, name: v }))}
                placeholder="Syndicate name"
                placeholderTextColor={theme.slate600}
                maxLength={30}
              />
            </View>
            <View style={{ gap: 3 }}>
              <MicroLabel>DESCRIPTION</MicroLabel>
              <TextInput
                style={INPUT}
                value={settingsForm.description}
                onChangeText={(v) => setSettingsForm((f) => ({ ...f, description: v }))}
                placeholder="Description"
                placeholderTextColor={theme.slate600}
                maxLength={200}
              />
            </View>
            <View style={{ gap: 3 }}>
              <MicroLabel>EMBLEM</MicroLabel>
              <View style={styles.emblemRow}>
                {EMBLEM_OPTIONS.map((o) => (
                  <Pressable
                    key={o.value}
                    onPress={() => setSettingsForm((f) => ({ ...f, emblem: o.value }))}
                    style={({ pressed }) => [
                      styles.emblemBtn,
                      settingsForm.emblem === o.value && styles.emblemBtnActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.emblemEmoji}>{o.value}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 10, paddingTop: 4, borderTopWidth: 1, borderTopColor: theme.border }}>
              <GhostButton label="Cancel" style={{ flex: 1 }} onPress={() => setShowSettings(false)} />
              <GoldButton
                label={settingsBusy ? '…' : 'Save Changes'}
                style={{ flex: 1 }}
                disabled={settingsBusy}
                onPress={() => void handleSaveSettings()}
              />
            </View>
            <View style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(239,68,68,0.20)' }}>
              <Pressable
                disabled={actionBusy === 'disband'}
                onPress={() => setDisbandOpen(true)}
                style={({ pressed }) => [styles.disbandBtn, pressed && styles.pressed, actionBusy === 'disband' && styles.disabledBtn]}
              >
                <Text style={styles.disbandBtnText}>⚠️ Disband Syndicate</Text>
              </Pressable>
              <Text style={styles.disbandHint}>Permanently deletes the syndicate, all data, and removes all members.</Text>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Disband confirm (native replacement for window.confirm) */}
      <Modal visible={disbandOpen} transparent animationType="fade" onRequestClose={() => setDisbandOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={[styles.modalTitle, { color: theme.danger }]}>DISBAND {clanTag?.toUpperCase()}?</Text>
            <Text style={styles.modalBody}>
              Are you ABSOLUTELY sure you want to disband this syndicate? This action CANNOT be undone. All members,
              activity, challenges, and chat messages will be permanently deleted.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <GhostButton label="CANCEL" style={{ flex: 1 }} onPress={() => setDisbandOpen(false)} />
              <GhostButton
                label={actionBusy === 'disband' ? 'DISBANDING…' : 'DISBAND FOREVER'}
                style={[styles.dangerGhost, { flex: 1 }]}
                onPress={() => { if (actionBusy !== 'disband') void handleDisbandClan(); }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Transfer leadership confirm */}
      <Modal
        visible={transferTarget !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setTransferTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>TRANSFER LEADERSHIP?</Text>
            <Text style={styles.modalBody}>
              Transfer leadership to {transferTarget?.name}? You will become a Co-Leader.
            </Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <GhostButton label="CANCEL" style={{ flex: 1 }} onPress={() => setTransferTarget(null)} />
              <GoldButton
                label={actionBusy === 'transfer' ? '…' : 'TRANSFER'}
                style={{ flex: 1 }}
                disabled={actionBusy === 'transfer'}
                onPress={() => {
                  if (transferTarget) void handleTransferLeadership(transferTarget.userTag, transferTarget.name);
                }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* Member inspect → full public dossier (non-admin; any signed-in user) */}
      <PublicDossierModal
        visible={dossierTag !== null}
        userTag={dossierTag}
        onClose={() => setDossierTag(null)}
      />
    </>
  );

  // ─── Render ─────────────────────────────────────────────────────────────────

  return (
    // Web panel root (clan-system.tsx:508): relative rounded-2xl border
    // border-slate-800/80 bg-slate-900/60 shadow-md p-2.5 overflow-hidden.
    // Light (canvas-verified): bg-white border-amber-200 (#FDE68A).
    <View style={[styles.panelRoot, light ? styles.panelRootLight : styles.panelRootDark]}>
      {/* Gold ambient glow (web :509 GlowBlob -top-12 -right-12 w-56 h-56) */}
      <GlowBlob color={light ? '#FEF3C7' : 'rgba(165,129,0,0.1)'} size={224} style={{ top: -48, right: -48 }} />
      {/* Header (web :511-521) — h2 row with Shield lucide SVG 16 gold +
          text-base font-black tracking-tight; p text-[11px] text-slate-400
          mt-1; row pb-2.5 border-b border-slate-800 mb-2.5. The old port
          rendered an emoji 🛡️ inside the title with no divider. */}
      <View style={[styles.headerRow, light ? styles.headerRowLight : styles.headerRowDark]}>
        <View style={styles.titleRow}>
          <ShieldIcon size={16} color={light ? L.gold : V4.gold} />
          <Text style={[styles.headerTitle, { color: light ? L.ink : V4.white }]}>
            Viper Clan &amp; Syndicate Guild HQ
          </Text>
        </View>
        <Text style={[styles.headerSub, light ? styles.headerSubLight : styles.headerSubDark]}>
          Form or join a syndicate, pool chips into the Treasury, complete weekly challenges, manage your crew, and dominate!
        </Text>
      </View>

      {/* Main tab strip — web :523 flex-wrap items-center gap-1 bg-slate-950
          p-1 rounded-xl border border-slate-800/60 mb-2.5. Buttons wrap onto
          two rows at 390px (NO flex:1 squeeze); ClanTabBtn px-3 py-1.5
          rounded-lg text-xs font-bold gap-1.5, icon 14 inherits text color. */}
      <View style={[styles.strip, light ? styles.stripLight : styles.stripDark]}>
        {MAIN_TABS.map((t) => (
          <Pressable
            key={t.id}
            style={({ pressed }) => [
              styles.tabBtn,
              tab === t.id && (light ? styles.tabBtnActiveLight : styles.tabBtnActiveDark),
              pressed && styles.pressed,
            ]}
            onPress={() => switchTab(t.id)}
          >
            <t.Icon
              size={14}
              color={
                tab === t.id
                  ? light
                    ? L.amber500
                    : V4.gold
                  : light
                    ? L.ink2
                    : V4.slate500
              }
            />
            <Text
              style={[
                styles.tabText,
                tab === t.id && (light ? styles.tabTextActiveLight : styles.tabTextActiveDark),
              ]}
            >
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {renderNotice()}

      {tab === 'mine' ? renderMine() : null}
      {tab === 'browse' || tab === 'form' ? (
        <ClanBrowse
          tab={tab}
          clans={clans}
          clansLoading={clansLoading}
          filteredClans={filteredClans}
          search={search}
          playerClanTag={clanTag}
          myJoinRequestTags={joinOutgoing.map((r) => r.clanTag)}
          joinBusyTag={actionBusy.startsWith('join-') ? actionBusy.slice(5) : null}
          formState={formState}
          formBusy={formBusy}
          onSearchChange={setSearch}
          onSetTab={switchTab}
          onJoinClan={(t, n) => void handleJoinClan(t, n)}
          onCancelJoinRequest={(t, n) => void handleCancelJoinRequest(t, n)}
          onFormStateChange={setFormState}
          onFormSubmit={() => void handleFormSubmit()}
        />
      ) : null}

      {renderModals()}
    </View>
  );
}

function makeStyles() {
  // Theme-reactive: rebuilt on every theme flip (useStyles) so baked colors
  // always match the live mode (same pattern as SocialPanel).
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
  // ── Panel root — the FULL-BLEED web card (web clan-system.tsx:508):
  //    rounded-2xl border-slate-800/80 bg-slate-900/60 shadow-md p-2.5
  //    overflow-hidden; light = bg-white border-amber-200 (#FDE68A).
  panelRoot: {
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
  // ── Header (web :511) — pb-2.5 border-b border-slate-800 mb-2.5
  headerRow: { paddingBottom: 10, borderBottomWidth: 1, marginBottom: 10 },
  headerRowDark: { borderBottomColor: V4.slate800 },
  headerRowLight: { borderBottomColor: L.amberBc },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 }, // web flex items-center gap-1.5
  headerTitle: { fontSize: 16, lineHeight: 24, fontWeight: '900', letterSpacing: -0.4, fontFamily: sansFamily('900') }, // web text-base font-black tracking-tight
  headerSub: { fontSize: 11, lineHeight: 16.5, marginTop: 4 }, // web text-[11px] mt-1
  headerSubDark: { color: V4.slate400, fontWeight: '400' },
  headerSubLight: { color: L.ink, fontWeight: '700' }, // light bolds slate-400 (measured fw700 #0F172A)
  // ── Tab strip (web :523) — flex-wrap items-center gap-1 bg-slate-950 p-1
  //    rounded-xl border-slate-800/60 mb-2.5; wraps to 2 rows at 390px.
  strip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    borderRadius: R.xl, // web rounded-xl = 14
    borderWidth: 1,
    padding: 4, // web p-1
    gap: 4, // web gap-1
    marginBottom: 10, // web mb-2.5
  },
  stripDark: { backgroundColor: '#020618', borderColor: 'rgba(29,41,61,0.6)' }, // bg-slate-950 border-slate-800/60
  stripLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  // ClanTabBtn (web :822): px-3 py-1.5 rounded-lg text-xs font-bold gap-1.5;
  // NO flex:1 — buttons keep natural width and wrap like the web.
  tabBtn: { flexDirection: 'row', gap: 6, paddingVertical: 6, paddingHorizontal: 12, borderRadius: R.lg, alignItems: 'center', borderWidth: 1, borderColor: 'transparent' },
  tabBtnActiveDark: { backgroundColor: 'rgba(165,129,0,0.2)', borderColor: 'rgba(165,129,0,0.4)' }, // bg-primary/20 border-primary/40 (primary renders #A58100 — canvas 2026-11-26)
  tabBtnActiveLight: { backgroundColor: 'rgba(245,163,62,0.2)', borderColor: 'rgba(245,163,62,0.4)' }, // light primary #f5a33e
  tabText: { color: light ? L.ink2 : V4.slate500, fontSize: 12, lineHeight: 16, fontWeight: '700' }, // web text-xs font-bold text-slate-500
  tabTextActiveDark: { color: V4.gold }, // web text-primary
  tabTextActiveLight: { color: L.amber500 }, // light text-primary #f5a33e
  // ── Clanless "My Clan" view (web :530-581) ──
  hiwWrap: { marginBottom: 16 }, // web mb-4 wrapper around HowSyndicatesWork
  // Empty card (web :572): p-5 rounded-2xl border-slate-800 bg-slate-950/60
  // text-center max-w-md mx-auto; light = bg-slate-950→ivory + amber-200 border.
  emptyCard: { alignItems: 'center', borderRadius: R.xxl, borderWidth: 1, padding: 20, width: '100%', alignSelf: 'center' },
  emptyCardDark: { backgroundColor: 'rgba(2,6,24,0.6)', borderColor: V4.slate800 },
  emptyCardLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  emptyIcon: { marginBottom: 12 }, // web Shield w-8 h-8 mx-auto mb-3
  emptyTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', textAlign: 'center' }, // web h3 text-sm font-bold
  emptyHint: { fontSize: 11, lineHeight: 16.5, textAlign: 'center', marginTop: 8, marginBottom: 16 }, // web mt-2 mb-4
  emptyHintDark: { color: V4.slate400, fontWeight: '400' },
  emptyHintLight: { color: L.ink, fontWeight: '700' },
  emptyBtnRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, // web gap-2
  // Web buttons (:577-578): px-2.5 py-1.5 rounded-lg text-[11px] font-bold;
  // gold = bg-primary text-primary-foreground (dark: no border; light adds
  // border-amber-600 — measured bdc #D97706 bw1); ghost = bg-slate-950
  // border-slate-800 text-slate-300 (light: ivory bg + amber-200 border).
  emptyGoldBtn: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: R.lg, alignItems: 'center', justifyContent: 'center' },
  emptyGoldBtnDark: { backgroundColor: V4.gold },
  emptyGoldBtnLight: { backgroundColor: L.amber500, borderWidth: 1, borderColor: L.amber600 },
  emptyGoldBtnText: { fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  emptyGoldBtnTextDark: { color: '#050506' },
  emptyGoldBtnTextLight: { color: L.ink, fontWeight: '800' }, // light fw800 measured
  emptyGhostBtn: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: R.lg, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emptyGhostBtnDark: { backgroundColor: '#020618', borderColor: V4.slate800 },
  emptyGhostBtnLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  emptyGhostBtnText: { fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  emptyGhostBtnTextDark: { color: V4.slate300 },
  emptyGhostBtnTextLight: { color: L.ink2 },
  subTabStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    backgroundColor: theme.cardAlt, // web bg-slate-950
    borderRadius: 8, // web rounded-lg
    borderWidth: 1,
    borderColor: theme.border, // border-slate-800/60 → theme.border
    padding: 4, // web p-1
    gap: 4, // web gap-1
  },
  subTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8, // web px-2
    paddingVertical: 4, // web py-1
    borderRadius: 6, // web rounded-md
    minHeight: 30,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  subTabBtnActive: { backgroundColor: 'rgba(165,129,0,0.2)', borderColor: 'rgba(165,129,0,0.3)' }, // web bg-primary/20 border-primary/30 (primary #A58100 canvas 2026-11-26)
  subTabText: { color: theme.slate500, fontSize: 11, fontWeight: '700' }, // web text-[11px] font-bold text-slate-500
  subTabTextActive: { color: theme.primary }, // web text-primary
  dotAmber: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.amber400 }, // web bg-amber-400
  dotRose: { width: 6, height: 6, borderRadius: 3, backgroundColor: theme.rose400 }, // web bg-rose-400
  notice: {
    borderWidth: 1,
    borderRadius: 10,
    backgroundColor: theme.cardAlt,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  noticeText: { fontSize: 12, lineHeight: 16, fontWeight: '600' },
  inviteBanner: {
    borderColor: 'rgba(165,129,0,0.3)', // web border-gold/30 (gold renders #A58100)
    backgroundColor: 'rgba(165,129,0,0.05)', // web bg-gold/5
    marginBottom: 16, // web mb-4 on the invites card (clan-system.tsx:542)
  },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.cardAlt, // web bg-slate-950/70
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    borderRadius: 12, // web rounded-xl
    padding: 10,
  },
  inviteTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web h3 text-sm font-bold text-white
  inviteEmblem: { fontSize: 20 }, // web span text-xl shrink-0
  inviteName: { color: theme.foreground, fontWeight: '700', fontSize: 12 }, // web text-xs font-bold
  inviteTag: {
    color: theme.bronze,
    fontSize: 10,
    fontFamily: monoFamily('400'),
    backgroundColor: 'rgba(94,68,32,0.1)', // web bg-bronze/10 (bronze renders #5E4420 — canvas 2026-11-26)
    borderWidth: 1,
    borderColor: 'rgba(94,68,32,0.3)', // web border-bronze/30
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  inviteMeta: { color: theme.slate500, fontSize: 10, marginTop: 2, fontFamily: monoFamily('400') }, // web text-slate-500 font-mono
  smallGhost: { paddingVertical: 4, paddingHorizontal: 8, minHeight: 26, borderRadius: 8 }, // web px-2 py-1 rounded-lg
  acceptBtn: {
    backgroundColor: '#059669', // web bg-emerald-600
    borderColor: 'transparent',
    paddingVertical: 4,
    paddingHorizontal: 8,
    minHeight: 26,
    borderRadius: 8,
  },
  clanHeadRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  clanEmblemBig: { fontSize: 20 }, // web text-xl
  clanNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  clanName: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  clanTagBadge: {
    color: theme.bronze,
    fontSize: 10,
    fontFamily: monoFamily('400'),
    backgroundColor: 'rgba(94,68,32,0.1)', // web bg-bronze/10 (bronze renders #5E4420 — canvas 2026-11-26)
    borderWidth: 1,
    borderColor: 'rgba(94,68,32,0.3)', // web border-bronze/30
    borderRadius: 4, // web rounded
    paddingHorizontal: 8, // web px-2
    paddingVertical: 2, // web py-0.5
  },
  clanDesc: { color: theme.mutedForeground, fontSize: 11, fontStyle: 'italic', marginTop: 3 }, // web text-[11px] text-slate-400 italic
  rankBadge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }, // web px-2 py-0.5 rounded-full
  rankBadgeText: { fontSize: 9, fontWeight: '700' },
  headBtn: { paddingVertical: 6, paddingHorizontal: 10, minHeight: 30, borderRadius: 8 },
  // Web Leave button: neutral bg-slate-950 text-slate-300 base — rose shows only
  // as a hover/press tint (hover:bg-rose-950/40 hover:text-rose-400).
  leaveBtn: { backgroundColor: theme.cardAlt, borderWidth: 1, borderColor: theme.border }, // web bg-slate-950 border-slate-800
  leaveBtnPressed: { backgroundColor: 'rgba(88,28,40,0.4)', borderColor: 'rgba(244,63,94,0.3)' }, // web hover:bg-rose-950/40 hover:border-rose-500/30
  leaveBtnText: { color: theme.slate300, fontSize: 13, fontWeight: '600' }, // web text-slate-300 text-xs font-bold
  // Confirm-modal danger button: same neutral base, rose border remains as the
  // destructive affordance (rose fill only appears on press).
  dangerGhost: { borderColor: 'rgba(244,63,94,0.3)', backgroundColor: theme.cardAlt }, // web bg-slate-950 hover:border-rose-500/30
  statGrid: { flexDirection: 'row', gap: 8 },
  statTileHalf: { maxWidth: '50%' }, // web grid-cols-2 — 5th tile sits in the left half
  statTile: {
    flex: 1,
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    borderRadius: 12, // web rounded-xl
    padding: 8, // web p-2
    gap: 3,
  },
  statValue: { color: theme.foreground, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  onlineLine: { color: theme.emerald400, fontSize: 9 }, // web text-emerald-400 text-[9px]
  xpTrack: {
    height: 6, // web h-1.5
    borderRadius: 999, // web rounded-full
    backgroundColor: theme.slate900, // web bg-slate-900
    overflow: 'hidden',
  },
  xpFill: { height: '100%', borderRadius: 999 }, // gradient via expo-linear-gradient (web from-amber-500 to-amber-300)
  xpMeta: { color: theme.slate500, fontSize: 9, fontVariant: ['tabular-nums'], fontFamily: monoFamily('400') }, // web text-[9px] text-slate-500 font-mono
  emblemRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  emblemBtn: {
    width: 46,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemBtnActive: { borderColor: theme.primary, backgroundColor: 'rgba(212,175,55,0.12)' },
  emblemEmoji: { fontSize: 20 },
  disbandBtn: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)', // web border-rose-500/30
    backgroundColor: 'rgba(220,38,38,0.2)', // web bg-rose-600/20
    borderRadius: 8, // web rounded-lg
    paddingVertical: 12,
    alignItems: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  disbandBtnText: { color: theme.rose400, fontSize: 12, fontWeight: '700' }, // web text-rose-400
  disbandHint: { color: 'rgba(251,113,133,0.6)', fontSize: 10, textAlign: 'center', fontFamily: monoFamily('400') }, // web text-rose-400/60 font-mono
  disabledBtn: { opacity: 0.5 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)', // web bg-black/60
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: theme.slate900, // web bg-slate-900
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.slate700, // web border-slate-700
    padding: 20,
    gap: 12,
    width: '100%',
    maxWidth: 448, // web max-w-md
  },
  modalTitle: { color: theme.foreground, fontWeight: '700', fontSize: 16, letterSpacing: 0.5 }, // web text-base font-bold
  modalBody: { color: theme.foreground, fontSize: 13, lineHeight: 19 },
  modalError: { color: theme.danger, fontSize: 12 },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
});
} // makeStyles

export default ClansPanel;
