// ============================================================================
// FriendsTab.tsx — native port of web social/friends-tab.tsx.
// Incoming requests (Accept/Decline), outgoing requests (Pending + Cancel →
// DELETE /api/friends/request?userTag=X), collapsible blocked players
// (Unblock — web <details>, hidden by default), friends list (Gift +25c /
// Block / Remove) and the Recent Matches "Killed by" rows with add-friend /
// add-rival actions (web FIX KILL-1 parity).
//
// Web-exact pass 2026-11-26 (LIVE-DOM 390x844, dark + light):
//   · radii follow the site scale — rounded-lg 10 · rounded-xl 14
//     (globals.css --radius 0.625rem; NOT the Tailwind v3 8/12).
//   · empty state = the web's boxed empty state (rounded-xl border-slate-800
//     bg-slate-950/60 p-4, Users icon 28 slate-600 mb-2, text-xs title,
//     text-[11px] hint mt-1) — ui.tsx EmptyState has no box/icon.
//   · the web ALWAYS renders <Pagination> at the bottom (even with 0 friends
//     — friends-tab.tsx:214, outside every conditional) → PaginationStrip.
//   · line heights: text-xs → 16 · text-[10px] sans → 15 · mono 10px → 14.3.
//   · dark alpha tints = rgba(v4.1 token) so RNW composites exactly like the
//     web; light mode solid overrides per globals.css:128-177 (ivory surfaces,
//     amber-200 borders, ink text, emerald-600 #059669, slate-800 → amber CTA).
// ============================================================================

import React, { useState } from 'react';
import { Pressable, ScrollView, View, StyleSheet } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, Loading, useStyles, getThemeMode } from '@/components/ui';
import { BanIcon, CheckIcon, SendIcon, UserPlusIcon, UsersIcon, XIcon, ActivityIcon } from '@/lib/icons';
import { timeAgo, type FriendItem, type PendingRequestItem, type BlockedPlayerItem, type RecentMatch } from './_types';
import { monoFamily } from '@/lib/fonts';
import { PaginationStrip, SocialEmptyBox, MiniGhostButton, SkeletonCards, V4, L, R } from './_bits';

interface FriendsTabProps {
  friends: FriendItem[];
  pendingReceived: PendingRequestItem[];
  pendingSent: PendingRequestItem[];
  blockedPlayers: BlockedPlayerItem[];
  recentMatches: RecentMatch[];
  friendsLoading: boolean;
  giftCooldowns: Set<string>;
  // FIX KILL-1: tags with a pending/outgoing friend state + tags already
  // added as rival this session (buttons show Sent / Rival ✓).
  killedByTags: Set<string>;
  addedRivalTags: Set<string>;
  onAddFriendFromMatch: (m: RecentMatch) => void;
  onAddRivalFromMatch: (m: RecentMatch) => void;
  onAccept: (req: PendingRequestItem) => void;
  onDecline: (req: PendingRequestItem) => void;
  onRemove: (f: FriendItem) => void;
  onGift: (f: FriendItem) => void;
  onBlock: (f: FriendItem) => void;
  onUnblock: (b: BlockedPlayerItem) => void;
  onCancelSent: (req: PendingRequestItem) => void;
  /** Open the public dossier for a player (web friends-tab onInspect parity —
   *  wired on outgoing-request names, friend names, and Killed-by names). */
  onInspect?: (tag: string) => void;
}

export function FriendsTab({
  friends, pendingReceived, pendingSent, blockedPlayers, recentMatches,
  friendsLoading, giftCooldowns, killedByTags, addedRivalTags,
  onAddFriendFromMatch, onAddRivalFromMatch,
  onAccept, onDecline, onRemove, onGift, onBlock, onUnblock, onCancelSent, onInspect,
}: FriendsTabProps) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  // STN-13 fix 9 — blocked players collapsible (web <details>, collapsed by
  // default).
  const [blockedOpen, setBlockedOpen] = useState(false);
  // Friends list pagination (web page/pageSize state, friends-tab.tsx:39-40)
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const totalFriends = friends.length;
  const pagedFriends = friends.slice((page - 1) * pageSize, page * pageSize);

  return (
    <View style={{ gap: 12 }}>
      {/* Incoming requests — web: amber-300 heading + UserPlus icon */}
      {pendingReceived.length > 0 ? (
        <View style={{ gap: 8 }}>
          <View style={styles.sectionHeading}>
            <UserPlusIcon size={14} color={light ? L.gold : V4.amber300} />
            <Text style={[styles.incomingHeading, light ? styles.incomingHeadingLight : styles.incomingHeadingDark]}>Incoming Requests ({pendingReceived.length})</Text>
          </View>
          {pendingReceived.map((req) => (
            <View
              key={req.id || req.userTag}
              style={[styles.incomingRow, light ? styles.incomingRowLight : styles.incomingRowDark]}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
                {/* STN-13 fix 7 — skin-tinted 🐍 avatar tile (web w-7 h-7) */}
                <View style={[styles.incomingTile, { backgroundColor: `${req.skinColor}20`, borderColor: `${req.skinColor}40` }]}>
                  <Text style={styles.incomingTileEmoji}>🐍</Text>
                </View>
                <View style={{ flexShrink: 1, gap: 1 }}>
                  <Text style={[styles.reqName, light ? styles.reqNameLight : styles.reqNameDark]} numberOfLines={1}>{req.name || req.userTag}</Text>
                  <Text style={[styles.reqTag, light ? styles.reqTagLight : styles.reqTagDark]}>#{req.userTag} · Lvl {req.level}</Text>
                </View>
              </View>
              <View style={styles.btnRow}>
                {/* Web accept: solid emerald-600 + white text + Check icon 10 */}
                <MiniGhostButton
                  label="Accept"
                  icon={<CheckIcon size={10} color="#FFFFFF" />}
                  textStyle={[styles.solidBtnText, light ? styles.solidBtnTextLight : styles.solidBtnTextDark]}
                  style={[styles.acceptBtn, light ? styles.acceptBtnLight : styles.acceptBtnDark]}
                  onPress={() => onAccept(req)}
                />
                {/* Web decline: bg-slate-800 border-slate-700 text-slate-300 + X
                    icon 10; light → amber CTA (#F5A33E/#D97706/ink fw800) */}
                <MiniGhostButton
                  label="Decline"
                  icon={<XIcon size={10} color={light ? L.ink : V4.slate300} />}
                  textStyle={[light ? styles.declineBtnTextLight : styles.declineBtnTextDark]}
                  style={[styles.declineBtn, light ? styles.declineBtnLight : styles.declineBtnDark]}
                  onPress={() => onDecline(req)}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {/* Outgoing requests — web parity: Pending chip + Cancel button */}
      {pendingSent.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Text style={[styles.outgoingHeading, light ? styles.outgoingHeadingLight : styles.outgoingHeadingDark]}>Outgoing Requests ({pendingSent.length})</Text>
          {pendingSent.map((req) => (
            <View key={req.id || req.userTag} style={[styles.outgoingRow, light ? styles.outgoingRowLight : styles.outgoingRowDark]}>
              {/* web :84 — SINGLE-LINE flex row: tile | name<button> | #tag |
                  ml-auto [Pending chip + Cancel]. Row height = tile 24 → 42. */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
                {/* STN-13 fix 8 — skin-tinted 🐍 avatar tile (web w-6 h-6) */}
                <View style={[styles.outgoingTile, { backgroundColor: `${req.skinColor}20`, borderColor: `${req.skinColor}40` }]}>
                  <Text style={styles.outgoingTileEmoji}>🐍</Text>
                </View>
                {/* Outgoing-request name → dossier (web friends-tab.tsx:88) */}
                {onInspect ? (
                  <Pressable
                    onPress={() => onInspect(req.userTag)}
                    accessibilityLabel="Inspect profile"
                    style={({ pressed }) => [styles.inspectNameWrap, pressed && styles.pressed]}
                  >
                    <Text style={[styles.reqName, light ? styles.reqNameLight : styles.reqNameDark]} numberOfLines={1}>{req.name || req.userTag}</Text>
                    <Text style={styles.inspectGlyph}>⤢</Text>
                  </Pressable>
                ) : (
                  <Text style={[styles.reqName, light ? styles.reqNameLight : styles.reqNameDark]} numberOfLines={1}>{req.name || req.userTag}</Text>
                )}
                <Text style={[styles.reqTagInline, light ? styles.reqTagLight : styles.reqTagDark]} numberOfLines={1}>#{req.userTag}</Text>
              </View>
              <View style={styles.btnRow}>
                {/* Web :97 — mono "Pending" chip (text-[10px] font-mono
                    text-amber-400 bg-amber-500/10 border-amber-500/30 px-2
                    py-0.5 rounded-full); light → amber-100/#FCD34D/#92400E. */}
                <View style={[styles.pendingChip, light ? styles.pendingChipLight : styles.pendingChipDark]}>
                  <Text style={[styles.pendingChipText, light ? styles.pendingChipTextLight : styles.pendingChipTextDark]}>Pending</Text>
                </View>
                {/* Web :101 — Cancel: bg-rose-600/10 border-rose-500/30
                    text-rose-300 px-2 py-0.5 rounded-lg + X icon 12. */}
                <MiniGhostButton
                  label="Cancel"
                  icon={<XIcon size={12} color={light ? L.redText : V4.rose300} />}
                  textStyle={[light ? styles.cancelTextLight : styles.cancelTextDark]}
                  style={[styles.cancelBtn, light ? styles.cancelBtnLight : styles.cancelBtnDark]}
                  onPress={() => onCancelSent(req)}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {/* Blocked players — STN-13 fix 9: collapsible, collapsed by default */}
      {blockedPlayers.length > 0 ? (
        <View style={{ gap: 8 }}>
          <Pressable
            onPress={() => setBlockedOpen((v) => !v)}
            style={({ pressed }) => [styles.blockedHeader, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ expanded: blockedOpen }}
          >
            <BanIcon size={14} color={light ? L.redText : V4.rose400} />
            <Text style={[styles.blockedHeading, light ? styles.blockedHeadingLight : styles.blockedHeadingDark]}>Blocked Players ({blockedPlayers.length})</Text>
            {/* S7 — web friends-tab.tsx:118 hint copy. */}
            <Text style={[styles.blockedHint, light ? styles.blockedHintLight : styles.blockedHintDark]}>— click to expand</Text>
          </Pressable>
          {blockedOpen ? blockedPlayers.map((b) => (
            <View key={b.id || b.userTag} style={[styles.outgoingRow, styles.blockedRow, light ? styles.blockedRowLight : null]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
                {/* 🚫 skin-tinted avatar tile (web w-7 h-7 rounded-lg) */}
                <View style={[styles.incomingTile, { backgroundColor: `${b.skinColor}20`, borderColor: `${b.skinColor}40` }]}>
                  <Text style={styles.incomingTileEmoji}>🚫</Text>
                </View>
                <View style={{ flexShrink: 1, gap: 1 }}>
                  <Text style={[styles.blockedName, light ? styles.blockedNameLight : styles.blockedNameDark]} numberOfLines={1}>{b.name || b.userTag}</Text>
                  <Text style={[styles.reqTag, light ? styles.reqTagLight : styles.reqTagDark]}>#{b.userTag} · Lvl {b.level}</Text>
                </View>
              </View>
              {/* Web :135 — Unblock: bg-emerald-600/20 border-emerald-500/30
                  text-emerald-300 px-2.5 py-1 rounded-lg (no icon). */}
              <MiniGhostButton
                label="Unblock"
                textStyle={[light ? styles.unblockTextLight : styles.unblockTextDark]}
                style={[styles.unblockBtn, light ? styles.unblockBtnLight : styles.unblockBtnDark]}
                onPress={() => onUnblock(b)}
              />
            </View>
          )) : null}
        </View>
      ) : null}

      {/* Friends list — STN-13 fix 10: scrollable (maxHeight 420 ≈ web 55vh) */}
      {friendsLoading ? (
        <SkeletonCards count={4} />
      ) : friends.length === 0 && pendingReceived.length === 0 && pendingSent.length === 0 ? (
        <SocialEmptyBox
          icon={<UsersIcon size={28} color={light ? '#334155' : V4.slate600} />}
          title="Your Friends List is Empty"
          hint='Use "Search Players" or enter a player tag above to send a friend request!'
        />
      ) : (
        <ScrollView
          style={styles.friendListScroll}
          contentContainerStyle={{ gap: 8 }} // web gap-2 (mobile grid)
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          {pagedFriends.map((f) => {
            const cooling = giftCooldowns.has(f.userTag);
            return (
              <View
                key={f.id || f.userTag}
                style={[styles.friendCard, light ? styles.friendCardLight : styles.friendCardDark]}
              >
                <View style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
                    <View style={[styles.skinTile, { backgroundColor: `${f.skinColor}20`, borderColor: `${f.skinColor}40` }]}>
                      <Text style={styles.skinEmoji}>🐍</Text>
                    </View>
                    <View style={{ flexShrink: 1 }}>
                      {/* Friend name → dossier (web friends-tab.tsx:167) */}
                      {onInspect ? (
                        <Pressable
                          onPress={() => onInspect(f.userTag)}
                          accessibilityLabel="Inspect profile"
                          style={({ pressed }) => [styles.inspectNameWrap, pressed && styles.pressed]}
                        >
                          <Text style={[styles.friendName, light ? styles.friendNameLight : styles.friendNameDark]} numberOfLines={1}>{f.name}</Text>
                          <Text style={[styles.extIconText, light ? styles.extIconLight : styles.extIconDark]}>⤢</Text>
                        </Pressable>
                      ) : (
                        <Text style={[styles.friendName, light ? styles.friendNameLight : styles.friendNameDark]} numberOfLines={1}>{f.name}</Text>
                      )}
                      <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]} numberOfLines={1}>
                        #{f.userTag}{f.clanTag ? ` · [${f.clanTag}]` : ''}
                      </Text>
                    </View>
                  </View>
                  {/* STN-13 fix 10 — X icon remove button (web p-1 text-slate-500) */}
                  <Pressable
                    onPress={() => onRemove(f)}
                    accessibilityLabel="Remove friend"
                    hitSlop={8}
                    style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
                  >
                    <XIcon size={12} color={light ? L.redText : V4.slate500} />
                  </Pressable>
                </View>
                <View style={styles.rowBetween}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    {/* STN-13 fix 12 — online dot emerald-400 (web bg-emerald-400) */}
                    <View style={[styles.onlineDot, { backgroundColor: f.online ? (light ? L.emeraldText : V4.emerald400) : light ? '#64748B' : V4.slate600 }]} />
                    <Text style={[styles.tag, { color: f.online ? (light ? L.emeraldText : V4.emerald400) : light ? L.ink2 : V4.slate500 }]}>
                      {f.online ? 'Online' : 'Offline'}
                    </Text>
                  </View>
                  <Text style={[styles.lvl, light ? styles.lvlLight : styles.lvlDark]}>Lvl {f.level}</Text>
                </View>
                <View style={styles.btnRowCards}>
                  {/* Web gift: bg-amber-600/20 border-amber-500/30 text-amber-300
                      + Send icon 10 (w-2.5); light → solid amber CTA tones. */}
                  <MiniGhostButton
                    label={cooling ? 'Cooldown…' : 'Gift +25c'}
                    icon={<SendIcon size={10} color={light ? L.gold : V4.amber300} />}
                    textStyle={[light ? styles.giftTextLight : styles.giftTextDark]}
                    style={[styles.cardBtn, light ? styles.giftBtnLight : styles.giftBtnDark, cooling ? styles.sentGhost : null]}
                    disabled={cooling}
                    onPress={cooling ? undefined : () => onGift(f)}
                  />
                  {/* Web :203 — Block: bg-rose-600/10 border-rose-500/30
                      text-rose-300 + Ban icon 10. */}
                  <MiniGhostButton
                    label="Block"
                    icon={<BanIcon size={10} color={light ? L.redText : V4.rose300} />}
                    textStyle={[light ? styles.cancelTextLight : styles.cancelTextDark]}
                    style={[styles.cardBtn, light ? styles.blockBtnLight : styles.blockBtnDark]}
                    onPress={() => onBlock(f)}
                  />
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      {/* Web ALWAYS renders Pagination (friends-tab.tsx:214-223) — even when
          the list is empty. */}
      <PaginationStrip
        page={page}
        pageSize={pageSize}
        total={totalFriends}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />

      {/* Recent Matches — web parity incl. Killed by actions (FIX KILL-1) */}
      {recentMatches.length > 0 ? (
        <View style={{ gap: 8 }}>
          <View style={styles.rowBetween}>
            <View style={styles.sectionHeading}>
              <ActivityIcon size={14} color={light ? L.ink : V4.slate400} />
              <Text style={[styles.outgoingHeading, light ? styles.outgoingHeadingLight : styles.outgoingHeadingDark]}>Your Recent Matches</Text>
            </View>
            <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]}>Last {recentMatches.length}</Text>
          </View>
          <View style={[styles.matchPanel, light ? styles.matchPanelLight : styles.matchPanelDark]}>
            {recentMatches.map((m, i) => {
              // Real-player killer → show name + Friend/Rival actions so the
              // player can hunt a rematch socially. Bot/boundary deaths just
              // note the killer name (no actions).
              const realKiller = m.status === 'COLLIDED' && !!m.killerTag && m.killerIsBot === false;
              const botKiller = m.status === 'COLLIDED' && !!m.killerName && !realKiller;
              const friendPending = realKiller && m.killerTag ? killedByTags.has(m.killerTag) : false;
              const rivalAdded = realKiller && m.killerTag ? addedRivalTags.has(m.killerTag) : false;
              return (
                <View key={`${m.createdAt}-${i}`} style={[styles.matchRow, i > 0 && styles.matchDivider]}>
                  <View style={styles.rowBetween}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
                      <View style={[styles.onlineDot, { backgroundColor: m.status === 'EXTRACTED' ? (light ? L.emeraldText : V4.emerald400) : light ? L.redText : V4.rose400 }]} />
                      <Text style={[styles.matchArena, light ? styles.friendNameLight : styles.friendNameDark]} numberOfLines={1}>{m.arenaName}</Text>
                      <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]}>{m.isOnline ? 'Online' : 'Practice'}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={[styles.matchChips, { color: m.status === 'EXTRACTED' ? (light ? L.emeraldText : V4.emerald400) : light ? L.redText : V4.rose400 }]}>
                        {m.status === 'EXTRACTED' ? `+${m.chipsEarned}c` : `-${m.chipsLost}c`}
                      </Text>
                      <Text style={[styles.tag, light ? styles.tagLight : styles.tagDark]}>{m.kills}💀</Text>
                      <Text style={[styles.tag, { color: light ? V4.slate600 : V4.slate600 }]}>{timeAgo(m.createdAt)}</Text> {/* web text-slate-600 */}
                    </View>
                  </View>
                  {realKiller || botKiller ? (
                    <View style={styles.killedByRow}>
                      <Text style={[styles.killedByLabel, light ? styles.tagLight : styles.killedByLabelDark]}>💀 Killed by</Text> {/* web text-slate-400 */}
                      {realKiller ? (
                        // Killer name → dossier (web friends-tab.tsx:271)
                        onInspect ? (
                          <Pressable
                            onPress={() => m.killerTag ? onInspect(m.killerTag) : undefined}
                            accessibilityLabel="Inspect profile"
                            style={({ pressed }) => [styles.inspectNameWrap, pressed && styles.pressed]}
                          >
                            <Text style={[styles.killerName, light ? styles.killerNameLight : styles.killerNameDark]} numberOfLines={1}>{m.killerName}</Text>
                            <Text style={styles.inspectGlyph}>⤢</Text>
                          </Pressable>
                        ) : (
                          <Text style={[styles.killerName, light ? styles.killerNameLight : styles.killerNameDark]} numberOfLines={1}>{m.killerName}</Text>
                        )
                      ) : (
                        <Text style={[styles.tag, { fontWeight: '700', color: light ? L.slate600 : V4.slate500 }]} numberOfLines={1}>
                          {m.killerName} (bot)
                        </Text>
                      )}
                      {realKiller && m.killerTag ? (
                        <View style={styles.btnRow}>
                          {/* Web :287 — Friend: bg-emerald-600/15 border-emerald-500/25
                              text-emerald-300 px-2 py-0.5 rounded-md + UserPlus 10. */}
                          <MiniGhostButton
                            label={friendPending ? 'Sent' : 'Friend'}
                            icon={<UserPlusIcon size={10} color={light ? L.emeraldText : V4.emerald300} />}
                            textStyle={[light ? styles.unblockTextLight : styles.friendTextDark]}
                            style={[styles.tinyBtn, friendPending ? styles.sentGhost : light ? styles.friendBtnLight : styles.friendBtnDark]}
                            disabled={friendPending}
                            onPress={friendPending ? undefined : () => onAddFriendFromMatch(m)}
                          />
                          {/* Web :298 — Rival: bg-rose-600/15 border-rose-500/25
                              text-rose-300 px-2 py-0.5 rounded-md + Swords 10. */}
                          <MiniGhostButton
                            label={rivalAdded ? 'Rival ✓' : 'Rival'}
                            icon={<BanIcon size={10} color={light ? L.redText : V4.rose300} />}
                            textStyle={[light ? styles.cancelTextLight : styles.cancelTextDark]}
                            style={[styles.tinyBtn, rivalAdded ? styles.sentGhost : light ? styles.rivalBtnLight : styles.rivalBtnDark]}
                            disabled={rivalAdded}
                            onPress={rivalAdded ? undefined : () => onAddRivalFromMatch(m)}
                          />
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
  pressed: { opacity: 0.85 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  btnRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }, // web gap-1.5
  btnRowCards: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap', paddingTop: 4 }, // web gap-1 (4px) pt-1
  // STN-13 fix 7 — section heading rows (web text-xs font-bold uppercase + icon)
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 6 }, // web gap-1.5
  incomingHeading: {
    fontSize: 12, // web text-xs
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6, // web tracking-wider @12px = 0.6
  },
  incomingHeadingDark: { color: V4.amber300 }, // web text-amber-300 → #FFD230
  incomingHeadingLight: { color: L.gold },
  outgoingHeading: {
    fontSize: 12, // web text-xs font-bold text-slate-400 uppercase tracking-wider
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  outgoingHeadingDark: { color: V4.slate400 },
  outgoingHeadingLight: { color: L.ink },
  // Incoming request row (web :54) — border-amber-500/20 bg-amber-500/5
  // rounded-xl p-2; light → ivory surfaces (canvas L). NOT rendered yet:
  // incomingRowDark = raw rgba so RNW composites like the web.
  incomingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: R.xl, // web rounded-xl = 14
    padding: 8, // web p-2 (mobile)
  },
  incomingRowDark: { borderColor: 'rgba(254,154,0,0.2)', backgroundColor: 'rgba(254,154,0,0.05)' },
  incomingRowLight: { borderColor: 'rgba(217,119,6,0.2)', backgroundColor: 'rgba(254,154,0,0.05)' },
  incomingTile: {
    width: 28, // web w-7 h-7
    height: 28,
    borderRadius: R.lg, // web rounded-lg = 10
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  incomingTileEmoji: { fontSize: 12 },
  outgoingTile: {
    width: 24, // web w-6 h-6
    height: 24,
    borderRadius: R.r4, // web rounded = 4
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outgoingTileEmoji: { fontSize: 11 },
  // web :60 — font-bold text-white text-xs (fs12 lh16; light → ink)
  reqName: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  reqNameDark: { color: '#FFFFFF' },
  reqNameLight: { color: L.ink },
  // web :61 — text-[10px] font-mono text-slate-500 (mono 400 cut on web;
  // fw700 cut is the RN mono bridge — measured lh 14.3)
  reqTag: { fontSize: 10, lineHeight: 14.3, fontFamily: monoFamily('700') },
  reqTagDark: { color: V4.slate500 },
  reqTagLight: { color: L.ink2, fontWeight: '700' },
  // web :95 — the outgoing #tag is an INLINE flex sibling (not stacked)
  reqTagInline: { fontSize: 10, lineHeight: 15, fontFamily: monoFamily('700') },
  // web :65 — Accept: bg-emerald-600 px-2 py-1 rounded-lg text-[10px] font-bold
  // + Check 10; dark emerald-600 = #009966 (v4.1), light = #059669.
  acceptBtn: { paddingHorizontal: 8, paddingVertical: 4, minHeight: 23, backgroundColor: 'transparent' },
  acceptBtnDark: { backgroundColor: V4.emerald600 },
  acceptBtnLight: { backgroundColor: '#059669' },
  solidBtnText: { color: '#FFFFFF' },
  solidBtnTextLight: { color: '#FFFFFF' },
  solidBtnTextDark: { color: '#FFFFFF' },
  // web :68 — Decline: bg-slate-800 border-slate-700 text-slate-300; light →
  // amber CTA (#F5A33E / #D97706 / ink fw800 — canvas L).
  declineBtn: { paddingHorizontal: 8, paddingVertical: 4, minHeight: 25 },
  declineBtnDark: { backgroundColor: V4.slate800, borderColor: V4.slate700 },
  declineBtnLight: { backgroundColor: L.amber500, borderColor: L.amber600 },
  declineBtnTextDark: { color: V4.slate300 },
  declineBtnTextLight: { color: L.ink, fontWeight: '800' },
  // Outgoing row (web :84) — px-3 py-2 rounded-lg border-slate-800
  // bg-slate-950/40; measured br10 h42.
  outgoingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderRadius: R.lg, // web rounded-lg = 10
    paddingHorizontal: 12, // web px-3
    paddingVertical: 8, // web py-2
  },
  outgoingRowDark: { backgroundColor: 'rgba(2,6,24,0.4)', borderColor: V4.slate800 },
  outgoingRowLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  // Web :97 — Pending chip (mono, px-2 py-0.5 rounded-full)
  pendingChip: {
    borderRadius: 999,
    paddingHorizontal: 8, // web px-2
    paddingVertical: 2, // web py-0.5
    borderWidth: 1,
  },
  pendingChipDark: { backgroundColor: 'rgba(254,154,0,0.1)', borderColor: 'rgba(254,154,0,0.3)' },
  pendingChipLight: { backgroundColor: L.amberBadgeBg, borderColor: L.amberBadgeBc },
  pendingChipText: { fontSize: 10, lineHeight: 15, fontFamily: monoFamily('400') },
  pendingChipTextDark: { color: V4.amber400 }, // web text-amber-400
  pendingChipTextLight: { color: L.amberBadgeText },
  // Web :101 — Cancel (px-2 py-0.5 rounded-lg bg-rose-600/10)
  cancelBtn: { paddingHorizontal: 8, paddingVertical: 2, minHeight: 21 },
  cancelBtnDark: { backgroundColor: 'rgba(237,0,62,0.1)', borderColor: 'rgba(255,32,86,0.3)' },
  cancelBtnLight: { backgroundColor: 'rgba(237,0,62,0.1)', borderColor: 'rgba(255,32,86,0.3)' },
  cancelTextDark: { color: V4.rose300 },
  cancelTextLight: { color: L.redText, fontWeight: '800' },
  // Blocked (web :116-142)
  blockedHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  blockedHeading: {
    fontSize: 12, // web text-xs
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  blockedHeadingDark: { color: V4.rose400 },
  blockedHeadingLight: { color: L.redText },
  blockedHint: { fontSize: 10, lineHeight: 15 }, // web text-[10px] font-normal normal-case
  blockedHintDark: { color: V4.slate500 },
  blockedHintLight: { color: L.ink2 },
  blockedRow: { borderRadius: R.xl }, // web rounded-xl (border-rose-500/15 bg-rose-500/5)
  blockedRowLight: { borderColor: 'rgba(237,0,62,0.15)', backgroundColor: 'rgba(237,0,62,0.05)' },
  blockedName: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  blockedNameDark: { color: V4.rose300 },
  blockedNameLight: { color: L.redText },
  // Unblock (web :135) — bg-emerald-600/20 border-emerald-500/30 text-emerald-300
  unblockBtn: { paddingHorizontal: 10, paddingVertical: 4, minHeight: 23 },
  unblockBtnDark: { backgroundColor: 'rgba(0,153,102,0.2)', borderColor: 'rgba(0,188,125,0.3)' },
  unblockBtnLight: { backgroundColor: 'rgba(5,150,105,0.2)', borderColor: 'rgba(4,120,87,0.3)' },
  unblockTextDark: { color: V4.emerald300 },
  unblockTextLight: { color: L.emeraldText, fontWeight: '700' },
  // Friend card (web :159) — p-2.5 rounded-2xl border-slate-800 bg-slate-950/70
  // gap-1.5; measured 368x113 pad10 br16 gap6.
  friendCard: {
    borderWidth: 1,
    borderRadius: R.xxl, // web rounded-2xl = 16
    padding: 10, // web p-2.5
    gap: 6, // web gap-1.5
  },
  friendCardDark: { backgroundColor: 'rgba(2,6,24,0.7)', borderColor: V4.slate800 },
  friendCardLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  skinTile: {
    width: 32, // web w-8 h-8
    height: 32,
    borderRadius: R.lg, // web rounded-lg = 10
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skinEmoji: { fontSize: 14 }, // web text-sm
  // web :164 — font-bold text-white (no size → inherits base 16/24)
  friendName: { fontSize: 16, lineHeight: 24, fontWeight: '700', flexShrink: 1 },
  friendNameDark: { color: '#FFFFFF' },
  friendNameLight: { color: L.ink },
  extIconText: { fontSize: 10 }, // web ExternalLink w-2.5 = 10
  extIconDark: { color: V4.slate500 },
  extIconLight: { color: L.ink2 },
  tag: { fontSize: 10, lineHeight: 15, fontFamily: monoFamily('700') }, // web text-[10px] font-mono (lh 15 measured)
  tagDark: { color: V4.slate500 },
  tagLight: { color: L.ink2, fontWeight: '700' },
  removeBtn: { padding: 4, borderRadius: R.r4 }, // web p-1 rounded
  onlineDot: { width: 6, height: 6, borderRadius: 3 },
  // web :189 — text-amber-400 (dark #FFB900; light → #B45309)
  lvl: { fontSize: 10, lineHeight: 15, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') },
  lvlDark: { color: V4.amber400 },
  lvlLight: { color: L.gold },
  // Card action buttons (web :196/:203) — px-2 py-0.5 rounded-lg text-[10px]
  cardBtn: { paddingHorizontal: 8, paddingVertical: 2, minHeight: 21 },
  giftBtnDark: { backgroundColor: 'rgba(217,119,6,0.2)', borderColor: 'rgba(254,154,0,0.3)' }, // bg-amber-600/20 border-amber-500/30
  giftBtnLight: { backgroundColor: 'rgba(217,119,6,0.2)', borderColor: 'rgba(254,154,0,0.3)' },
  giftTextDark: { color: V4.amber300 },
  giftTextLight: { color: L.gold },
  blockBtnDark: { backgroundColor: 'rgba(237,0,62,0.1)', borderColor: 'rgba(255,32,86,0.3)' }, // bg-rose-600/10 border-rose-500/30
  blockBtnLight: { backgroundColor: 'rgba(237,0,62,0.1)', borderColor: 'rgba(255,32,86,0.3)' },
  sentGhost: { opacity: 0.55 },
  friendListScroll: { maxHeight: 420 }, // web max-h-[55vh] ≈ 420 on mobile (nestedScrollEnabled)
  // Recent Matches panel (web :233) — rounded-xl border-slate-800/60
  // bg-slate-950/80; rows px-3 py-2, divide-slate-900.
  matchPanel: { borderRadius: R.xl, borderWidth: 1, overflow: 'hidden' },
  matchPanelDark: { borderColor: 'rgba(29,41,61,0.6)', backgroundColor: 'rgba(2,6,24,0.8)' },
  matchPanelLight: { borderColor: L.amberBc, backgroundColor: L.ivory },
  matchRow: { gap: 6, paddingVertical: 8, paddingHorizontal: 12 }, // web px-3 py-2
  matchDivider: { borderTopWidth: 1, borderTopColor: V4.slate900 }, // web divide-slate-900
  matchArena: { fontWeight: '700', fontSize: 11, lineHeight: 15, flexShrink: 1 }, // web text-[11px] font-bold
  matchChips: { fontSize: 11, lineHeight: 15, fontWeight: '700', fontVariant: ['tabular-nums'], fontFamily: monoFamily('700') }, // web font-mono
  killedByRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingLeft: 14, // web ml-3.5
    marginTop: 6, // web mt-1.5
    flexWrap: 'wrap',
  },
  killedByLabel: { fontSize: 11, lineHeight: 15 }, // web text-[11px] text-slate-400
  killedByLabelDark: { color: V4.slate400 },
  killerName: { fontWeight: '700', fontSize: 11, lineHeight: 15, flexShrink: 1 }, // web text-gold font-bold text-[11px]
  killerNameDark: { color: V4.gold },
  killerNameLight: { color: L.gold },
  // Killed-by action buttons (web :287/:298) — px-2 py-0.5 rounded-md text-[9px]
  tinyBtn: { paddingHorizontal: 8, paddingVertical: 2, minHeight: 20, borderRadius: R.md }, // rounded-md = 8
  friendBtnDark: { backgroundColor: 'rgba(0,153,102,0.15)', borderColor: 'rgba(0,188,125,0.25)' }, // bg-emerald-600/15 border-emerald-500/25
  friendBtnLight: { backgroundColor: 'rgba(5,150,105,0.15)', borderColor: 'rgba(4,120,87,0.25)' },
  friendTextDark: { color: V4.emerald300 },
  rivalBtnDark: { backgroundColor: 'rgba(237,0,62,0.15)', borderColor: 'rgba(255,32,86,0.25)' }, // bg-rose-600/15 border-rose-500/25
  rivalBtnLight: { backgroundColor: 'rgba(237,0,62,0.15)', borderColor: 'rgba(255,32,86,0.25)' },
  // Inspectable player-name buttons (web: name <button> + ExternalLink icon)
  inspectNameWrap: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 1, maxWidth: '100%' },
  inspectGlyph: { color: light ? L.ink2 : V4.slate500, fontSize: 11 },
  });
}

export default FriendsTab;
