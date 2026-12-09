// ============================================================================
// clan/ClanOverview.tsx — native port of web clan/clan-overview.tsx.
// The dense sub-view: join-request approvals (Leader/Co-Leader), perks
// roadmap, top richest members, treasury bank (deposit/withdraw + quick
// deposits 10/25/50/MAX), war teaser, Leader-only clan shop, weekly challenge
// preview, member roster with role actions (promote/demote/kick/transfer/
// payout — gating identical to web), invite-by-name/tag search, chat feed.
// ============================================================================

import React, { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, TextInput, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { theme, Panel, GoldButton, GhostButton, EmptyState, Loading, useStyles } from '@/components/ui';
import { countryFlag } from '@/lib/game-config';
import {
  CoinsIcon, CrownIcon, ChevronUpIcon, ChevronDownIcon, UserMinusIcon,
} from '@/lib/icons';
import {
  PERK_ROADMAP, SHOP_ITEMS, RANK_COLORS, RANK_BADGE, CHALLENGE_ICONS, isOnline,
  type ClanInfo, type ClanMember, type ChatMessage, type ClanChallenge, type ClanStats,
  type JoinRequestIncomingRow, type QuickDeposit, type MineSubTab,
} from './_types';
import { monoFamily } from '@/lib/fonts';

interface ClanOverviewProps {
  isLeader: boolean;
  canManage: boolean;
  myClanInfo: ClanInfo | null;
  clanStats: ClanStats | null;
  xpProgress: number;
  xpNeeded: number;
  members: ClanMember[];
  membersLoading: boolean;
  chatMessages: ChatMessage[];
  chatLoading: boolean;
  challenges: ClanChallenge[];
  depositAmount: string;
  broadcast: string;
  quickDeposits: QuickDeposit[];
  actionBusy: string;
  onDepositAmountChange: (v: string) => void;
  onBroadcastChange: (v: string) => void;
  onDeposit: (amt?: number) => void;
  onWithdraw: () => void;
  onBroadcast: () => void;
  onShopPurchase: (itemId: string) => void;
  onPromote: (userTag: string, name: string) => void;
  onDemote: (userTag: string, name: string) => void;
  onKick: (userTag: string, name: string) => void;
  onTransfer: (userTag: string, name: string) => void;
  onPayout: (userTag: string) => void;
  onInvite: (userTag: string) => Promise<boolean>;
  joinRequests: JoinRequestIncomingRow[];
  onRespondJoinRequest: (requestId: string, action: 'accept' | 'decline', requesterName: string) => void;
  onInspect: (m: ClanMember) => void;
  onSetMineSub: (tab: MineSubTab) => void;
  playerUserTag: string | undefined;
}

interface PlayerSearchResult {
  userTag: string;
  name: string;
  country: string;
  level: number;
  clanTag: string | null;
}

function rankBadge(rank: string) {
  return RANK_BADGE[rank] || RANK_BADGE.Viper;
}

export function ClanOverview({
  isLeader, canManage, myClanInfo, clanStats,
  xpProgress, xpNeeded, members, membersLoading, chatMessages, chatLoading,
  challenges, depositAmount, broadcast, quickDeposits, actionBusy,
  onDepositAmountChange, onBroadcastChange, onDeposit, onWithdraw, onBroadcast,
  onShopPurchase, onPromote, onDemote, onKick, onTransfer, onPayout, onInvite,
  joinRequests, onRespondJoinRequest, onInspect, onSetMineSub, playerUserTag,
}: ClanOverviewProps) {
  const styles = useStyles(makeStyles);
  const [showInviteInput, setShowInviteInput] = useState(false);
  const [inviteTag, setInviteTag] = useState('');
  // Invite by NAME search (suggested players) or by pasting a VM tag — same
  // as web T50, powered by /api/players/search.
  const [inviteResults, setInviteResults] = useState<PlayerSearchResult[]>([]);
  const [inviteSearching, setInviteSearching] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const searchSeq = useRef(0);

  const inviteQueryLooksLikeTag = /^vm-[a-z0-9]{3,10}$/i.test(inviteTag.trim());

  // Debounced live search while typing a name (skipped when it's already a tag)
  useEffect(() => {
    const q = inviteTag.trim();
    if (q.length < 2 || /^vm-/i.test(q)) {
      setInviteResults([]);
      setInviteSearching(false);
      return;
    }
    const seq = ++searchSeq.current;
    setInviteSearching(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const data = await apiJson<{ players?: PlayerSearchResult[] }>(
            `/api/players/search?query=${encodeURIComponent(q)}&limit=6`,
          );
          if (seq === searchSeq.current) {
            setInviteResults(Array.isArray(data.players) ? data.players : []);
            setShowResults(true);
          }
        } catch {
          if (seq === searchSeq.current) setInviteResults([]);
        } finally {
          if (seq === searchSeq.current) setInviteSearching(false);
        }
      })();
    }, 250);
    return () => clearTimeout(timer);
  }, [inviteTag]);

  function pickInvitePlayer(p: PlayerSearchResult) {
    setInviteTag(p.userTag);
    setShowResults(false);
    setInviteResults([]);
  }

  async function submitInvite() {
    const tag = inviteTag.trim();
    if (!tag) return;
    if (!inviteQueryLooksLikeTag) return; // must be a full VM tag (typed or picked)
    const ok = await onInvite(tag);
    if (ok) {
      setInviteTag('');
      setShowInviteInput(false);
      setShowResults(false);
      setInviteResults([]);
    }
  }

  const top3 = [...members].sort((a, b) => b.bankedChips - a.bankedChips).slice(0, 3);
  const medals = ['🥇', '🥈', '🥉'];
  const memberCount = myClanInfo?.memberCount || 0;
  const maxMembers = myClanInfo?.maxMembers || 30;

  return (
    <View style={{ gap: 12 }}>
      {/* ── Join Requests (Leader/Co-Leader approval) ─────────────────────── */}
      {canManage && joinRequests.length > 0 ? (
        <View style={styles.requestPanel}>
          <Text style={styles.requestTitle}>
            ➕ Join Requests ({joinRequests.length}){' '}
            <Text style={styles.requestHint}>— players waiting for your approval</Text>
          </Text>
          {joinRequests.map((r) => (
            <View key={r.id} style={styles.requestRow}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.requestName} numberOfLines={1}>
                  {countryFlag(r.country)} {r.name}{' '}
                  <Text style={styles.requestTag}>{r.userTag}</Text>
                </Text>
                <Text style={styles.requestMeta}>Lvl {r.level} · {r.bankedChips.toLocaleString()}c</Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {/* Web accept: bg-emerald-600 text-white */}
                <GhostButton
                  style={styles.acceptBtn}
                  label={actionBusy === `joinreq-${r.id}` ? '…' : 'ACCEPT'}
                  disabled={actionBusy === `joinreq-${r.id}`}
                  onPress={() => onRespondJoinRequest(r.id, 'accept', r.name)}
                />
                {/* Web decline: bg-slate-950 border-slate-800 text-slate-400 */}
                <GhostButton
                  label="Reject"
                  style={styles.rejectBtn}
                  onPress={() => onRespondJoinRequest(r.id, 'decline', r.name)}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {/* ── Perks Roadmap ─────────────────────────────────────────────────── */}
      <View style={styles.perkPanel}>
        <Text style={styles.perkTitle}>⭐ Perks Roadmap</Text>
        <View style={{ gap: 6 }}>
          {PERK_ROADMAP.map((perk) => {
            const unlocked = (myClanInfo?.level || 1) >= perk.level;
            return (
              <View key={perk.level} style={[styles.perkCard, { borderColor: unlocked ? 'rgba(245,158,11,0.3)' : theme.border, backgroundColor: unlocked ? 'rgba(245,158,11,0.05)' : theme.cardAlt }, !unlocked && styles.perkLocked]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[styles.perkLvl, { color: unlocked ? theme.amber300 : theme.slate500 }]}>LVL {perk.level}</Text>
                  <Text style={[styles.perkName, { color: unlocked ? theme.foreground : theme.slate500 }]}>{perk.title}</Text>
                  {!unlocked ? <Text style={styles.perkLockIcon}>🔒</Text> : null}
                </View>
                <Text style={[styles.perkDesc, { color: unlocked ? theme.slate300 : theme.slate600 }]}>
                  {perk.desc}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {/* ── Top Richest Members ───────────────────────────────────────────── */}
      {members.length > 0 ? (
        <View style={styles.richestPanel}>
          <Text style={styles.richestTitle}>🏆 Top Richest Members</Text>
          {top3.map((m, i) => (
            <View key={m.userTag} style={styles.richestRow}>
              <Text style={styles.medal}>{medals[i] ?? '🏅'}</Text>
              <Text style={styles.richestName} numberOfLines={1}>{m.name}</Text>
              <Text style={styles.richestChips}>{m.bankedChips.toLocaleString()}c</Text>
            </View>
          ))}
        </View>
      ) : null}

      {/* ── Clan Treasury Bank ────────────────────────────────────────────── */}
      <Panel>
        <View style={styles.treasuryHead}>
          {/* C2 — web :205 uses a Coins icon + "Clan Treasury Bank" (no 💰). */}
          <View style={styles.treasuryTitleRow}>
            <CoinsIcon size={12} color={theme.emerald400} />
            <Text style={styles.treasuryTitle}>Clan Treasury Bank</Text>
          </View>
          <Text style={styles.treasuryValue}>{(myClanInfo?.bankedChips || 0).toLocaleString()}c</Text>
        </View>
        <View style={styles.treasuryInputRow}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            value={depositAmount}
            onChangeText={onDepositAmountChange}
            placeholder="Amount..."
            placeholderTextColor={theme.slate600}
            keyboardType="number-pad"
          />
          <GoldButton
            label={actionBusy === 'deposit' ? '…' : 'Deposit'}
            small
            style={styles.depositBtn}
            disabled={actionBusy === 'deposit'}
            onPress={() => onDeposit()}
          />
        </View>
        {/* Quick deposit buttons + Withdraw */}
        <View style={styles.quickRow}>
          {quickDeposits.map((qd) => (
            <Pressable
              key={qd.label}
              disabled={qd.value <= 0 || actionBusy === 'deposit'}
              onPress={() => onDeposit(qd.value)}
              style={({ pressed }) => [
                styles.quickBtn,
                (qd.value <= 0 || actionBusy === 'deposit') && styles.quickBtnDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.quickBtnText}>
                {qd.label} ({qd.value.toLocaleString()}c)
              </Text>
            </Pressable>
          ))}
          <Pressable
            disabled={actionBusy === 'withdraw' || !depositAmount}
            onPress={onWithdraw}
            style={({ pressed }) => [
              styles.quickBtn,
              styles.withdrawBtn,
              (actionBusy === 'withdraw' || !depositAmount) && styles.quickBtnDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.quickBtnText, { color: 'rgba(251,113,133,0.8)' }]}>
              {actionBusy === 'withdraw' ? '…' : 'Withdraw'}
            </Text>
          </Pressable>
        </View>
      </Panel>

      {/* ── War teaser ────────────────────────────────────────────────────── */}
      <View style={styles.warTeaser}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.warTeaserTitle}>⚔️ Clan Wars — a kill race with a chip pot</Text>
          <Text style={styles.warTeaserBody}>
            Our Leader can wager Treasury chips on a rival clan (their treasury auto-matches it). We then just play
            normal matches — every real-player kill scores 1 point. First clan to 50 takes the whole pot. The other
            clan can&apos;t refuse; only a War Shield blocks it.
          </Text>
        </View>
        {/* Web wars CTA: bg-rose-600 text-white */}
        <GhostButton label="How wars work →" style={styles.warCta} onPress={() => onSetMineSub('wars')} />
      </View>

      {/* ── Clan Shop (Leader only) ───────────────────────────────────────── */}
      {isLeader ? (
        <View style={styles.shopPanel}>
          <Text style={styles.shopTitle}>
            🛒 Clan Shop <Text style={styles.shopHint}>— spend treasury chips on perks</Text>
          </Text>
          {SHOP_ITEMS.map((item) => (
            <Pressable
              key={item.id}
              disabled={actionBusy === 'shop' || (myClanInfo?.bankedChips || 0) < item.cost}
              onPress={() => onShopPurchase(item.id)}
              style={({ pressed }) => [
                styles.shopItem,
                (actionBusy === 'shop' || (myClanInfo?.bankedChips || 0) < item.cost) && styles.quickBtnDisabled,
                pressed && styles.pressed,
              ]}
            >
              <View style={styles.shopItemHead}>
                <Text style={styles.shopEmoji}>{item.emoji}</Text>
                <Text style={styles.shopCost}>{item.cost.toLocaleString()}c</Text>
              </View>
              <Text style={styles.shopName}>{item.name}</Text>
              <Text style={styles.shopDesc}>{item.desc}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {/* ── Weekly Challenges preview ─────────────────────────────────────── */}
      {challenges.length > 0 ? (
        <View style={styles.chPreviewPanel}>
          <View style={styles.chPreviewHead}>
            <Text style={styles.chPreviewTitle}>⚔️ Weekly Challenges</Text>
            <Pressable onPress={() => onSetMineSub('challenges')}>
              <Text style={styles.chPreviewLink}>View All →</Text>
            </Pressable>
          </View>
          {challenges.slice(0, 3).map((ch) => {
            const pct = Math.min(100, Math.floor((ch.progress / ch.target) * 100));
            const done = ch.progress >= ch.target;
            return (
              <View
                key={ch.id}
                style={[
                  styles.chPreviewCard,
                  {
                    borderColor: ch.claimed ? 'rgba(16,185,129,0.3)' : done ? 'rgba(245,158,11,0.4)' : theme.border,
                    backgroundColor: ch.claimed ? 'rgba(16,185,129,0.05)' : done ? 'rgba(245,158,11,0.1)' : theme.cardAlt,
                  },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.chPreviewIcon}>{ch.claimed ? '✅' : (CHALLENGE_ICONS[ch.type] || '🎯')}</Text>
                  <Text style={styles.chPreviewName} numberOfLines={1}>{ch.title}</Text>
                </View>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${pct}%`,
                        backgroundColor: ch.claimed ? theme.emerald500 : done ? theme.amber400 : 'rgba(217,119,6,0.6)',
                      },
                    ]}
                  />
                </View>
                <Text style={styles.chPreviewMeta}>
                  {ch.progress}/{ch.target} · +{ch.reward.toLocaleString()}c
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {/* ── Member Roster ─────────────────────────────────────────────────── */}
      <View style={{ gap: 6 }}>
        <View style={styles.rosterHead}>
          <Text style={styles.rosterTitle}>👥 Member Roster ({memberCount})</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={styles.rosterMax}>Max: {maxMembers}</Text>
            {memberCount < maxMembers ? (
              <Pressable
                onPress={() => setShowInviteInput((v) => !v)}
                style={({ pressed }) => [styles.inviteToggle, pressed && styles.pressed]}
              >
                <Text style={styles.inviteToggleText}>➕ Invite Player</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
        {/* Roles legend — ranks were a common source of confusion (web T50) */}
        <Text style={styles.rolesLegend}>
          <Text style={{ color: theme.amber300, fontWeight: '700' }}>Leader</Text> — full control{'   '}
          <Text style={{ color: theme.bronze, fontWeight: '700' }}>Co-Leader</Text> — kicks Vipers &amp; claims rewards
          (max 2){'   '}
          <Text style={{ color: theme.mutedForeground, fontWeight: '700' }}>Viper</Text> — member: deposit, chat, invite
        </Text>

        {showInviteInput ? (
          <View style={styles.inviteBox}>
            <View style={styles.inviteRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={inviteTag}
                onChangeText={(t) => {
                  setInviteTag(t);
                  setShowResults(true);
                }}
                onSubmitEditing={() => void submitInvite()}
                placeholder="Search player name, or paste a VM tag…"
                placeholderTextColor="#475569"
                maxLength={20}
                autoCapitalize="none"
              />
              <GoldButton
                small
                label={actionBusy === 'invite' ? '…' : 'SEND INVITE'}
                disabled={actionBusy === 'invite' || !inviteQueryLooksLikeTag}
                onPress={() => void submitInvite()}
              />
              <Pressable
                onPress={() => {
                  setShowInviteInput(false);
                  setInviteTag('');
                  setShowResults(false);
                  setInviteResults([]);
                }}
                style={({ pressed }) => [styles.inviteCancel, pressed && styles.pressed]}
              >
                <Text style={styles.inviteCancelText}>✕</Text>
              </Pressable>
            </View>
            {/* Live name-search results */}
            {showResults && inviteTag.trim().length >= 2 && !inviteQueryLooksLikeTag ? (
              <View style={styles.inviteResults}>
                {inviteSearching && inviteResults.length === 0 ? (
                  <Text style={styles.inviteResultEmpty}>Searching players…</Text>
                ) : inviteResults.length === 0 ? (
                  <Text style={styles.inviteResultEmpty}>No players found — check the spelling, or paste their VM tag.</Text>
                ) : (
                  inviteResults.map((p) => {
                    const inClan = members.some((m) => m.userTag === p.userTag);
                    return (
                      <Pressable
                        key={p.userTag}
                        disabled={inClan}
                        onPress={() => pickInvitePlayer(p)}
                        style={({ pressed }) => [
                          styles.inviteResultRow,
                          inClan && styles.inviteResultDisabled,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={styles.inviteResultName} numberOfLines={1}>
                          {countryFlag(p.country)} {p.name} <Text style={styles.inviteResultTag}>#{p.userTag}</Text>
                        </Text>
                        <Text style={styles.inviteResultMeta}>
                          {inClan ? 'Already here' : `Lvl ${p.level}${p.clanTag ? ` · [${p.clanTag}]` : ''}`}
                        </Text>
                      </Pressable>
                    );
                  })
                )}
              </View>
            ) : null}
            <Text style={styles.inviteHint}>
              Start typing a <Text style={{ color: theme.mutedForeground, fontWeight: '700' }}>name</Text> and tap a
              result, or paste a full <Text style={{ color: theme.mutedForeground, fontWeight: '700' }}>VM tag</Text> for
              manual entry.
            </Text>
          </View>
        ) : null}

        {membersLoading ? (
          <Loading label="LOADING MEMBERS…" />
        ) : (
          <Panel style={{ gap: 0 }}>
            {members.length === 0 ? (
              <EmptyState title="No members." />
            ) : (
              members.map((m) => {
                const canPromote = isLeader && m.clanRank === 'Viper';
                const canDemote = isLeader && m.clanRank === 'Co-Leader';
                const canTransfer = isLeader && m.clanRank === 'Co-Leader';
                // Co-Leaders can only kick Vipers (the API rejects the rest)
                const canKick =
                  canManage && m.clanRank !== 'Leader' && (isLeader || m.clanRank === 'Viper') && m.userTag !== playerUserTag;
                const online = isOnline(m.lastSeenAt);
                const isSelf = m.userTag === playerUserTag;
                const badge = rankBadge(m.clanRank || 'Viper');
                const busy = actionBusy !== '';
                return (
                  <View key={m.userTag} style={styles.memberRow}>
                    <View style={styles.memberInfo}>
                      <View style={styles.flagBox}>
                        <Text style={styles.flag}>{countryFlag(m.country)}</Text>
                        <View style={[styles.onlineDot, { backgroundColor: online ? theme.success : theme.mutedForeground }]} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={styles.memberNameRow}>
                          <Text style={styles.memberName} numberOfLines={1}>{m.name}</Text>
                          <Text style={styles.memberTag}>{m.userTag}</Text>
                          {m.clanRank ? (
                            <View style={[styles.rankBadge, { backgroundColor: badge.bg, borderColor: badge.border }]}>
                              <Text style={[styles.rankBadgeText, { color: badge.fg }]}>{m.clanRank.toUpperCase()}</Text>
                            </View>
                          ) : null}
                          {isSelf ? <Text style={styles.selfNote}>(you)</Text> : null}
                        </View>
                        <Text style={styles.memberMeta}>
                          Lvl {m.level} · {m.bankedChips.toLocaleString()}c ·{' '}
                          <Text style={{ color: online ? theme.success : theme.mutedForeground }}>
                            {online ? 'online' : 'offline'}
                          </Text>
                        </Text>
                      </View>
                    </View>
                    <View style={styles.memberActions}>
                      {/* C4 — web :400-413 action glyph tones: Crown amber-300,
                          Promote bronze, Demote rose-300, Kick rose-400,
                          Payout emerald-300. */}
                      {canTransfer ? (
                        <Pressable disabled={busy} onPress={() => onTransfer(m.userTag, m.name)} style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
                          <CrownIcon size={13} color={theme.amber300} />
                        </Pressable>
                      ) : null}
                      {canPromote ? (
                        <Pressable disabled={busy} onPress={() => onPromote(m.userTag, m.name)} style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
                          <ChevronUpIcon size={13} color={theme.bronze} />
                        </Pressable>
                      ) : null}
                      {canDemote ? (
                        <Pressable disabled={busy} onPress={() => onDemote(m.userTag, m.name)} style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
                          <ChevronDownIcon size={13} color={theme.rose300} />
                        </Pressable>
                      ) : null}
                      {canKick ? (
                        <Pressable disabled={busy} onPress={() => onKick(m.userTag, m.name)} style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
                          <UserMinusIcon size={13} color={theme.rose400} />
                        </Pressable>
                      ) : null}
                      {canManage && !isSelf ? (
                        <Pressable disabled={busy} onPress={() => onPayout(m.userTag)} style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
                          <CoinsIcon size={13} color={theme.emerald300} />
                        </Pressable>
                      ) : null}
                      <Pressable onPress={() => onInspect(m)} style={({ pressed }) => [styles.inspectBtn, pressed && styles.pressed]}>
                        <Text style={styles.inspectBtnText}>Inspect</Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })
            )}
          </Panel>
        )}
      </View>

      {/* ── Chat Feed ─────────────────────────────────────────────────────── */}
      <Panel style={{ gap: 0 }}>
        <View style={styles.chatHead}>
          <Text style={styles.chatTitle}>💬 Syndicate Chat Feed</Text>
        </View>
        {chatLoading ? (
          <Loading label="LOADING CHAT…" />
        ) : (
          <>
            <FlatList
              data={chatMessages}
              keyExtractor={(msg) => msg.id}
              scrollEnabled={false}
              nestedScrollEnabled
              renderItem={({ item }) => {
                const rankColor = RANK_COLORS[item.rank] || theme.mutedForeground;
                return (
                  <View style={styles.chatMsg}>
                    <Text style={styles.chatMsgMeta}>
                      <Text style={{ color: rankColor, fontWeight: '800' }}>{item.senderName}</Text>
                      <Text style={styles.chatMsgRank}> [{item.rank}]</Text>
                      {' · '}
                      {new Date(item.createdAt).toLocaleTimeString()}
                    </Text>
                    <Text style={styles.chatMsgText}>{item.message}</Text>
                  </View>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.chatEmpty}>No messages yet. Be the first to post!</Text>
              }
            />
            <View style={styles.chatInputRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={broadcast}
                onChangeText={onBroadcastChange}
                maxLength={300}
                placeholder="Type a message..."
                placeholderTextColor={theme.slate600}
                onSubmitEditing={onBroadcast}
              />
              <GoldButton
                label={actionBusy === 'broadcast' ? '…' : 'SEND'}
                small
                disabled={actionBusy === 'broadcast' || !broadcast.trim()}
                onPress={onBroadcast}
              />
            </View>
          </>
        )}
      </Panel>
    </View>
  );
}

function makeStyles() {
  return StyleSheet.create({
  requestPanel: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.3)', // web border-rose-500/30
    backgroundColor: 'rgba(244,63,94,0.05)', // web bg-rose-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 8,
  },
  requestTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  requestHint: { color: theme.slate500, fontWeight: '400', fontSize: 10 }, // web text-slate-500 font-normal
  requestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    borderRadius: 8, // web rounded-lg
    padding: 8,
  },
  requestName: { color: theme.foreground, fontSize: 12, fontWeight: '700' }, // web text-xs font-bold
  requestTag: { color: theme.slate500, fontWeight: '400', fontSize: 9, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  requestMeta: { color: theme.slate500, fontSize: 10, fontVariant: ['tabular-nums'], marginTop: 2, fontFamily: monoFamily('400') },
  rejectBtn: { borderColor: theme.border, backgroundColor: theme.cardAlt, paddingVertical: 4, paddingHorizontal: 10, minHeight: 26, borderRadius: 8 }, // web bg-slate-950 border-slate-800
  acceptBtn: {
    backgroundColor: '#059669', // web bg-emerald-600
    borderColor: 'transparent',
    paddingVertical: 4,
    paddingHorizontal: 10,
    minHeight: 26,
    borderRadius: 8,
  },
  perkPanel: {
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.2)', // web border-amber-500/20
    backgroundColor: 'rgba(245,158,11,0.05)', // web bg-amber-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 8,
  },
  perkTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  perkCard: {
    borderWidth: 1,
    borderRadius: 12, // web rounded-xl
    padding: 10, // web p-2.5
    gap: 3,
    backgroundColor: theme.cardAlt, // web bg-slate-950/60 (locked)
  },
  perkLocked: { opacity: 0.6 },
  perkLvl: { fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') }, // web text-[10px] font-mono font-bold
  perkName: { fontSize: 12, fontWeight: '700' }, // web text-xs font-bold
  perkLockIcon: { fontSize: 11 },
  perkDesc: { fontSize: 10, lineHeight: 14 }, // web text-[10px]
  richestPanel: {
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)', // web border-emerald-500/20
    backgroundColor: 'rgba(16,185,129,0.05)', // web bg-emerald-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 6,
  },
  richestTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700', marginBottom: 2 }, // web text-sm font-bold
  richestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    borderRadius: 8, // web rounded-lg
    padding: 8,
  },
  medal: { fontSize: 14 },
  richestName: { color: theme.foreground, fontSize: 12, fontWeight: '700', flex: 1 }, // web text-xs font-bold
  richestChips: { color: theme.emerald400, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') }, // web text-[11px] font-mono text-emerald-400 font-bold
  treasuryHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  treasuryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  treasuryTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  treasuryValue: { color: theme.emerald400, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') }, // web font-mono font-bold text-emerald-400
  treasuryInputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    backgroundColor: theme.cardAlt, // web bg-slate-950
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    borderRadius: 8, // web rounded-lg
    paddingHorizontal: 12, // web px-3
    paddingVertical: 8, // web py-2
    color: theme.foreground,
    fontSize: 12, // web text-xs
    fontFamily: monoFamily('400'), // web font-mono
  },
  depositBtn: {
    backgroundColor: '#059669', // web bg-emerald-600
    borderColor: 'transparent',
    paddingVertical: 6,
    paddingHorizontal: 12,
    minHeight: 32,
    borderRadius: 8,
  },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  quickBtn: {
    borderWidth: 1,
    borderColor: 'rgba(16,185,129,0.2)', // web border-emerald-500/20
    backgroundColor: theme.slate900, // web bg-slate-900
    borderRadius: 4, // web rounded
    paddingHorizontal: 8, // web px-2
    paddingVertical: 4, // web py-1
    minHeight: 28,
    justifyContent: 'center',
  },
  quickBtnDisabled: { opacity: 0.3 },
  withdrawBtn: {
    borderColor: 'rgba(244,63,94,0.2)', // web border-rose-500/20
    marginLeft: 'auto',
  },
  quickBtnText: { color: 'rgba(52,211,153,0.8)', fontSize: 10, fontWeight: '700' }, // C3 — web text-[10px] font-bold text-emerald-400/80
  warTeaser: {
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.25)', // web border-rose-500/25
    backgroundColor: 'rgba(244,63,94,0.05)', // web bg-rose-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  warTeaserTitle: { color: theme.foreground, fontSize: 12, fontWeight: '700' }, // web text-xs font-bold
  warTeaserBody: { color: theme.mutedForeground, fontSize: 10, lineHeight: 14, marginTop: 3 }, // web text-[10px] text-slate-400
  warCta: {
    backgroundColor: '#E11D48', // web bg-rose-600
    borderColor: 'transparent',
    paddingVertical: 6,
    paddingHorizontal: 12,
    minHeight: 30,
    borderRadius: 8,
  },
  shopPanel: {
    borderWidth: 1,
    borderColor: 'rgba(212,175,55,0.2)', // web border-gold/20
    backgroundColor: 'rgba(74,58,38,0.05)', // web bg-bronze-dark/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 8,
  },
  shopTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  shopHint: { color: theme.slate500, fontWeight: '400', fontSize: 10, fontFamily: monoFamily('400') }, // web font-mono font-normal text-slate-500
  shopItem: {
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    backgroundColor: theme.cardAlt, // web bg-slate-950/80
    borderRadius: 12, // web rounded-xl
    padding: 10,
    gap: 2,
  },
  shopItemHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  shopEmoji: { fontSize: 15 },
  shopCost: { color: theme.goldBright, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') }, // web text-xs font-mono font-bold text-reward
  shopName: { color: theme.foreground, fontSize: 11, fontWeight: '700' }, // web text-[11px] font-bold
  shopDesc: { color: theme.slate500, fontSize: 10 }, // web text-[10px] text-slate-500
  chPreviewPanel: {
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.2)', // web border-amber-500/20
    backgroundColor: 'rgba(245,158,11,0.05)', // web bg-amber-500/5
    borderRadius: theme.radius, // web rounded-2xl
    padding: 12,
    gap: 8,
  },
  chPreviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chPreviewTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  chPreviewLink: { color: theme.amber400, fontSize: 10, fontWeight: '700' }, // web text-[10px] font-bold text-amber-400
  chPreviewCard: {
    borderWidth: 1,
    borderRadius: 12, // web rounded-xl
    padding: 10, // web p-2.5
    gap: 6,
  },
  chPreviewIcon: { fontSize: 12 },
  chPreviewName: { color: theme.foreground, fontSize: 10, fontWeight: '700', flex: 1 }, // web text-[10px] font-bold
  chPreviewMeta: { color: theme.slate500, fontSize: 9, fontVariant: ['tabular-nums'], fontFamily: monoFamily('400') }, // web text-[9px] text-slate-500 font-mono
  track: {
    height: 6, // web h-1.5
    borderRadius: 999, // web rounded-full
    backgroundColor: theme.slate900, // web bg-slate-900
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 999 },
  rosterHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  rosterTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  rosterMax: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  inviteToggle: {
    borderWidth: 1,
    borderColor: 'rgba(122,95,58,0.2)', // web border-bronze/20
    backgroundColor: theme.slate900, // web bg-slate-900
    borderRadius: 4, // web rounded
    paddingHorizontal: 8, // web px-2
    paddingVertical: 4, // web py-1
  },
  inviteToggleText: { color: theme.bronze, fontSize: 10, fontWeight: '700' }, // web text-[10px] font-bold text-bronze
  rolesLegend: { color: theme.mutedForeground, fontSize: 9, lineHeight: 14 }, // web text-[9px] text-slate-500
  inviteBox: {
    borderWidth: 1,
    borderColor: theme.border, // web border-border
    backgroundColor: theme.card, // web bg-card
    borderRadius: 12, // web rounded-xl
    padding: 8, // web p-2
    gap: 8,
  },
  inviteRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  inviteCancel: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  inviteCancelText: { color: theme.mutedForeground, fontSize: 14 },
  inviteResults: {
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    backgroundColor: theme.cardAlt, // web bg-slate-950/90
    borderRadius: 8, // web rounded-lg
    overflow: 'hidden',
  },
  inviteResultRow: {
    paddingHorizontal: 12, // web px-3
    paddingVertical: 8, // web py-2
    minHeight: 40,
    justifyContent: 'center',
    borderBottomWidth: 1,
    borderBottomColor: theme.slate900, // web border-slate-900
  },
  inviteResultDisabled: { opacity: 0.4 },
  inviteResultName: { color: theme.foreground, fontSize: 12, fontWeight: '700' }, // web text-xs font-bold
  inviteResultTag: { color: theme.slate500, fontWeight: '400', fontSize: 10, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  inviteResultMeta: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') },
  inviteResultEmpty: { color: theme.slate500, fontSize: 11, padding: 10 }, // web text-[11px] text-slate-500
  inviteHint: { color: theme.slate500, fontSize: 9 }, // web text-[9px] text-slate-500
  memberRow: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: theme.slate900, // web divide-slate-900
  },
  memberInfo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flagBox: { width: 32, height: 32, borderRadius: 8, backgroundColor: theme.border, borderWidth: 1, borderColor: 'rgba(51,65,85,0.6)', alignItems: 'center', justifyContent: 'center' }, // web w-8 h-8 rounded-lg bg-slate-800/60 border-slate-700/60
  flag: { fontSize: 16 }, // web text-base
  onlineDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 2,
    borderColor: theme.card,
  },
  memberNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  memberName: { color: theme.foreground, fontSize: 12, fontWeight: '700' }, // web text-xs font-bold
  memberTag: { color: theme.slate500, fontSize: 9, fontFamily: monoFamily('400') }, // web text-[9px] font-mono text-slate-500
  rankBadge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }, // web px-2 py-0.5 rounded-full
  rankBadgeText: { fontSize: 9, fontWeight: '700' },
  selfNote: { color: theme.mutedForeground, fontSize: 10 },
  memberMeta: { color: theme.slate500, fontSize: 10, fontVariant: ['tabular-nums'], marginTop: 2, fontFamily: monoFamily('400') },
  memberActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: 4, // web rounded
    backgroundColor: theme.slate900, // web bg-slate-900
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnText: { fontSize: 13 },
  inspectBtn: {
    borderWidth: 1,
    borderColor: 'rgba(122,95,58,0.2)', // web border-bronze/20
    backgroundColor: theme.slate900, // web bg-slate-900
    borderRadius: 4, // web rounded
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 30,
    justifyContent: 'center',
  },
  inspectBtnText: { color: theme.bronze, fontSize: 10, fontWeight: '700' }, // web text-bronze
  chatHead: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: theme.border },
  chatTitle: { color: theme.foreground, fontSize: 14, fontWeight: '700' }, // web text-sm font-bold
  chatMsg: {
    backgroundColor: theme.cardAlt, // web bg-slate-950/60
    borderWidth: 1,
    borderColor: theme.border, // web border-slate-800
    borderRadius: 8, // web rounded-lg
    padding: 8,
    marginHorizontal: 12,
    marginTop: 8,
    gap: 2,
  },
  chatMsgMeta: { color: theme.slate500, fontSize: 10, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  chatMsgRank: { color: theme.mutedForeground },
  chatMsgText: { color: theme.foreground, fontSize: 12, lineHeight: 16 },
  chatEmpty: { color: theme.slate500, fontSize: 12, textAlign: 'center', paddingVertical: 16 },
  chatInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  },
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  });
}

export default ClanOverview;
