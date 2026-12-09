// ============================================================================
// clan/ClanBrowse.tsx — native port of web clan/clan-browse.tsx.
// Browse tab: how-it-works strip, search filter, clan cards with LEVEL /
// MEMBERS / TREASURY mini-stats and the four join button states (Already a
// Member / Clan Full / Requested — Tap to Cancel / Request to Join).
// Form tab: create form (name / tag 3-5 chars / description / emblem select)
// with "Formation: Free".
//
// 2026-11-26 clans audit — rebuilt web-exact from the LIVE PWA DOM (390×844,
// dark + light, canvas-verified colors):
//   search   = single input box h 30.5: rounded-xl (14) border-slate-800
//              bg-slate-950 pl-8 (32) pr-2.5 (10) py-1.5 (6) text-[11px] lh
//              16.5, Search lucide 12×12 absolute left-2.5 (was: icon+input
//              row gap-8, radius 12, pl 12)
//   clan card= p-2.5 rounded-2xl border-slate-800 bg-slate-950/70 shadow-md
//              flex-col gap-2 (was: opaque cardAlt, no shadow); emblem text-xl
//              lh28, name text-xs lh16, tag lh15 bronze tints
//              rgba(94,68,32,.1)/(.3) (was stale #7A5F3A base), desc lh16.5
//   tiles    = grid gap-1.5 (6, was 8); tile p-1.5 rounded bg-slate-900/60
//              border-slate-800 (was opaque slate-900); values lh15 + light
//              remaps (amber→#B45309, treasury→#047857, labels→#1E293B fw700)
//   join CTA = compact w-full py-1.5 rounded-lg text-[11px] bg-primary
//              (#A58100 canvas) — was the 48px GoldButton (fs14 fw800)
//   empty    = web empty card (Shield/Search 32 slate-600 + h3 + p + compact
//              CTA); loading = 6× PanelSkeleton h-52 pulse cards (was a
//              "LOADING…" EmptyState)
//   form     = p-3 card gap-3; title Plus lucide 16 text-info + text-sm
//              font-black mb-3 (was ➕ emoji); inputs rounded-lg (10) py-1.5
//              text-[11px] lh16.5; EMBLEM = web-exact select-style box (was
//              emoji grid); footer CTA px-3 py-2 + Award lucide 12 (was 🏆
//              GoldButton)
// ============================================================================

import React, { useState } from 'react';
import { Modal, Pressable, TextInput, View, StyleSheet, ScrollView } from 'react-native';
import { Text } from '@/components/AppText';
import { theme, MicroLabel, getThemeMode, useStyles } from '@/components/ui';
import { SearchIcon, ShieldIcon, PlusIcon, AwardIcon, CheckIcon, LoaderIcon } from '@/lib/icons';
import { V4, L, R } from '../social/_bits';
import { EMBLEM_OPTIONS, type ClanInfo, type Tab } from './_types';
import { ClanHowItWorks } from './ClanHowItWorks';
import { monoFamily } from '@/lib/fonts';

export interface ClanFormState {
  name: string;
  tag: string;
  motto: string;
  emblem: string;
  description: string;
}

interface ClanBrowseProps {
  tab: Tab;
  clans: ClanInfo[];
  clansLoading: boolean;
  filteredClans: ClanInfo[];
  search: string;
  playerClanTag: string | null;
  myJoinRequestTags: string[];
  joinBusyTag: string | null;
  formState: ClanFormState;
  formBusy: boolean;
  onSearchChange: (v: string) => void;
  onSetTab: (tab: Tab) => void;
  onJoinClan: (tag: string, name: string) => void;
  onCancelJoinRequest: (clanTag: string, clanName: string) => void;
  onFormStateChange: (updater: (f: ClanFormState) => ClanFormState) => void;
  onFormSubmit: () => void;
}

/** Web PanelSkeleton (count 6, h-52): 12px-spaced 208px pulse cards. */
function SkeletonCards({ light }: { light: boolean }) {
  const styles = useStyles(makeStyles);
  return (
    <View>
      {Array.from({ length: 6 }).map((_, i) => (
        <View
          key={i}
          style={[
            styles.skeletonCard,
            { borderColor: light ? 'rgba(253,230,138,0.8)' : 'rgba(29,41,61,0.8)', backgroundColor: light ? 'rgba(15,23,43,0.12)' : 'rgba(15,23,43,0.6)' },
          ]}
        />
      ))}
    </View>
  );
}

export function ClanBrowse({
  tab, clans, clansLoading, filteredClans, search,
  playerClanTag, myJoinRequestTags, joinBusyTag, formState, formBusy,
  onSearchChange, onSetTab, onJoinClan, onCancelJoinRequest, onFormStateChange, onFormSubmit,
}: ClanBrowseProps) {
  const styles = useStyles(makeStyles);
  const light = getThemeMode() === 'light';
  const [emblemPickerOpen, setEmblemPickerOpen] = useState(false);
  const goldText = light ? L.ink : '#050506';
  const goldBg = light ? L.amber500 : V4.gold;
  const goldBc = light ? L.amber600 : 'transparent';
  const ink = light ? L.ink : V4.white;
  const bodyColor = light ? L.ink : V4.slate400;
  const bodyWeight: '400' | '700' = light ? '700' : '400';

  if (tab === 'browse') {
    return (
      <View style={styles.browseWrap}>
        <ClanHowItWorks />
        {/* Web :38-41 — one input box: Search 12×12 absolute left-2.5, input
            pl-8 pr-2.5 py-1.5 rounded-xl text-[11px] placeholder slate-600. */}
        <View style={[styles.searchBox, light ? styles.surfaceLight : styles.surfaceDark]}>
          <View style={styles.searchIconWrap}>
            <SearchIcon size={12} color={light ? L.ink2 : V4.slate500} />
          </View>
          <TextInput
            style={[styles.searchInput, { color: ink }]}
            value={search}
            onChangeText={onSearchChange}
            placeholder="Search clans by name or tag..."
            placeholderTextColor={light ? '#94A3B8' : V4.slate600}
            autoCapitalize="none"
          />
        </View>
        {clansLoading ? (
          <SkeletonCards light={light} />
        ) : clans.length === 0 ? (
          <View style={[styles.emptyCard, light ? styles.emptyCardLight : styles.emptyCardDark]}>
            <ShieldIcon size={32} color={light ? theme.slate600 : V4.slate600} style={styles.emptyIcon} />
            <Text style={[styles.emptyTitle, { color: ink }]}>No Clans Found</Text>
            <Text style={[styles.emptyHint, { color: bodyColor, fontWeight: bodyWeight }]}>
              No syndicates yet. Be the first!
            </Text>
            <Pressable
              style={({ pressed }) => [styles.emptyGoldBtn, { backgroundColor: goldBg, borderColor: goldBc }, pressed && styles.pressed]}
              onPress={() => onSetTab('form')}
            >
              <Text style={[styles.emptyGoldBtnText, { color: goldText, fontWeight: light ? '800' : '700' }]}>
                Form the First Syndicate
              </Text>
            </Pressable>
          </View>
        ) : filteredClans.length === 0 ? (
          <View style={[styles.emptyCard, light ? styles.emptyCardLight : styles.emptyCardDark]}>
            <SearchIcon size={32} color={light ? theme.slate600 : V4.slate600} style={styles.emptyIcon} />
            <Text style={[styles.emptyTitle, { color: ink }]}>No Matches</Text>
            <Text style={[styles.emptyHint, { color: bodyColor, fontWeight: bodyWeight }]}>
              No syndicate matches &quot;{search}&quot;. Try another name or tag.
            </Text>
          </View>
        ) : (
          filteredClans.map((clan) => {
            const isJoined = playerClanTag === clan.tag;
            const isFull = clan.memberCount >= (clan.maxMembers || 30);
            const isRequested = myJoinRequestTags.includes(clan.tag);
            const joinDisabled =
              isJoined || isFull || (!!playerClanTag && !isJoined) || joinBusyTag === clan.tag;
            // Web border-amber-500/40 when requested (amber-500 renders
            // #FE9A00 dark / #FCD34D light solid border).
            const cardBc = isRequested
              ? (light ? '#FCD34D' : 'rgba(254,154,0,0.4)')
              : (light ? L.amberBc : V4.slate800);
            return (
              <View
                key={clan.tag}
                style={[
                  styles.clanCard,
                  { borderColor: cardBc },
                  light ? styles.clanCardLight : styles.clanCardDark,
                ]}
              >
                <View style={styles.clanHead}>
                  <View style={styles.clanHeadLeft}>
                    <Text style={[styles.clanEmblem, { color: ink }]}>{clan.emblem || '🐍'}</Text>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[styles.clanName, { color: ink }]} numberOfLines={1}>{clan.name}</Text>
                      {/* Web: the tag is an INLINE span whose line box is the
                          parent's 24px strut (16×1.5) — 16px name + 24px line
                          = 40px block; the 19px chip paints 4px into it. */}
                      <View style={styles.tagStrut}>
                        <Text
                          style={[
                            styles.clanTag,
                            { color: V4.bronze },
                            light ? styles.tagChipLight : styles.tagChipDark,
                          ]}
                        >
                          [{clan.tag}]
                        </Text>
                      </View>
                    </View>
                  </View>
                  {isRequested ? (
                    <View style={[styles.requestedBadge, light ? styles.requestedBadgeLight : styles.requestedBadgeDark]}>
                      <Text style={[styles.requestedText, { color: light ? '#92400E' : V4.amber300 }]}>REQUESTED</Text>
                    </View>
                  ) : null}
                </View>
                {/* NO numberOfLines — the web clan-browse description <p> has
                    no line-clamp; descriptions are free text and must show in
                    full (the old clamp-2 truncated long descriptions). */}
                {clan.description ? (
                  <Text style={[styles.clanDesc, { color: bodyColor, fontWeight: bodyWeight }]}>
                    &quot;{clan.description}&quot;
                  </Text>
                ) : null}
                <View style={styles.miniStats}>
                  <View style={[styles.miniStat, light ? styles.miniStatLight : styles.miniStatDark]}>
                    <MicroLabel>LEVEL</MicroLabel>
                    <Text
                      style={[
                        styles.miniStatValue,
                        { color: light ? L.gold : V4.amber400, fontWeight: light ? '700' : '400' },
                      ]}
                    >
                      {clan.level}
                    </Text>
                  </View>
                  <View style={[styles.miniStat, light ? styles.miniStatLight : styles.miniStatDark]}>
                    <MicroLabel>MEMBERS</MicroLabel>
                    <Text
                      style={[
                        styles.miniStatValue,
                        { color: ink, fontWeight: light ? '400' : '400' },
                      ]}
                    >
                      {clan.memberCount}/{clan.maxMembers || 30}
                    </Text>
                  </View>
                  <View style={[styles.miniStat, light ? styles.miniStatLight : styles.miniStatDark]}>
                    <MicroLabel>TREASURY</MicroLabel>
                    <Text
                      style={[
                        styles.miniStatValue,
                        { color: light ? L.emeraldText : V4.emerald400, fontWeight: light ? '700' : '400' },
                      ]}
                    >
                      {clan.bankedChips >= 1_000_000
                        ? `${(clan.bankedChips / 1_000_000).toFixed(1)}M`
                        : clan.bankedChips.toLocaleString()}
                    </Text>
                  </View>
                </View>
                {isJoined ? (
                  <View style={[styles.stateBtn, light ? styles.stateBtnLight : styles.stateBtnDark]}>
                    <Text style={[styles.stateBtnTextDisabled, { color: light ? L.ink2 : V4.slate500 }]}>
                      Already a Member
                    </Text>
                  </View>
                ) : isFull && !isRequested ? (
                  <View style={[styles.stateBtn, light ? styles.stateBtnLight : styles.stateBtnDark]}>
                    <Text style={[styles.stateBtnTextDisabled, { color: light ? L.ink2 : V4.slate500 }]}>
                      Clan Full
                    </Text>
                  </View>
                ) : isRequested ? (
                  <Pressable
                    onPress={() => onCancelJoinRequest(clan.tag, clan.name)}
                    disabled={joinBusyTag === clan.tag}
                    style={({ pressed }) => [
                      styles.stateBtn,
                      
                      light ? styles.stateBtnRequestedLight : styles.stateBtnRequestedDark,
                      pressed && styles.pressed,
                    ]}
                  >
                    {joinBusyTag === clan.tag ? (
                      <LoaderIcon size={12} color={light ? '#92400E' : V4.amber300} />
                    ) : (
                      <CheckIcon size={12} color={light ? '#92400E' : V4.amber300} />
                    )}
                    <Text style={[styles.requestedBtnText, { color: light ? '#92400E' : V4.amber300 }]}>
                      Requested — Tap to Cancel
                    </Text>
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={() => onJoinClan(clan.tag, clan.name)}
                    disabled={joinDisabled}
                    style={({ pressed }) => [
                      styles.joinBtn,
                      joinDisabled
                        ? (light ? styles.stateBtnLight : styles.stateBtnDark)
                        : { backgroundColor: goldBg, borderColor: goldBc },
                      pressed && styles.pressed,
                    ]}
                  >
                    {joinBusyTag === clan.tag ? (
                      <LoaderIcon size={12} color={joinDisabled ? (light ? L.ink2 : V4.slate500) : goldText} />
                    ) : null}
                    <Text
                      style={[
                        joinDisabled ? styles.stateBtnTextDisabled : styles.joinBtnText,
                        {
                          color: joinDisabled ? (light ? L.ink2 : V4.slate500) : goldText,
                          fontWeight: !joinDisabled && light ? '800' : '700',
                        },
                      ]}
                    >
                      Request to Join
                    </Text>
                  </Pressable>
                )}
              </View>
            );
          })
        )}
      </View>
    );
  }

  // ── tab === 'form' ─────────────────────────────────────────────────────────
  return (
    // Web form card (:110): max-w-xl mx-auto p-3 rounded-2xl border-slate-800
    // bg-slate-950/60 shadow-md; light = ivory bg + amber-200 border.
    <View style={[styles.formCard, light ? styles.formCardLight : styles.formCardDark]}>
      <View style={styles.formTitleRow}>
        <PlusIcon size={16} color={light ? L.info : V4.info} />
        <Text style={[styles.formTitle, { color: ink }]}>Form a New Viper Syndicate Clan</Text>
      </View>
      <View style={styles.formFields}>
        <View>
          <MicroLabel>SYNDICATE NAME</MicroLabel>
          <TextInput
            style={[styles.input, { color: ink }, light ? styles.surfaceLightIvory : styles.surfaceDarkInput]}
            value={formState.name}
            onChangeText={(v) => onFormStateChange((f) => ({ ...f, name: v }))}
            placeholder="e.g. Omega Extractions"
            placeholderTextColor={light ? '#94A3B8' : V4.slate600}
            maxLength={30}
          />
        </View>
        <View>
          <MicroLabel>CLAN TAG (3-5 CHARS)</MicroLabel>
          <TextInput
            style={[styles.input, { color: ink, fontFamily: monoFamily('400') }, light ? styles.surfaceLightIvory : styles.surfaceDarkInput]} // web font-mono on tag input
            value={formState.tag}
            onChangeText={(v) => onFormStateChange((f) => ({ ...f, tag: v.toUpperCase() }))}
            placeholder="e.g. OMG"
            placeholderTextColor={light ? '#94A3B8' : V4.slate600}
            maxLength={5}
            autoCapitalize="characters"
          />
        </View>
        <View>
          <MicroLabel>DESCRIPTION</MicroLabel>
          <TextInput
            style={[styles.input, { color: ink }, light ? styles.surfaceLightIvory : styles.surfaceDarkInput]}
            value={formState.motto}
            onChangeText={(v) => onFormStateChange((f) => ({ ...f, motto: v }))}
            placeholder="e.g. Extraction above all else."
            placeholderTextColor={light ? '#94A3B8' : V4.slate600}
            maxLength={200}
          />
        </View>
        <View>
          <MicroLabel>EMBLEM LOGO</MicroLabel>
          {/* Web :116 = native <select> of EMBLEM_OPTIONS. Rest-state twin:
              same input box (h 30, py-1.5 px-2.5 rounded-lg text-[11px]);
              tap opens the RN picker modal (the native dropdown equivalent). */}
          <Pressable
            style={({ pressed }) => [
              styles.selectBox,
              light ? styles.surfaceLightIvory : styles.surfaceDarkInput,
              pressed && styles.pressed,
            ]}
            onPress={() => setEmblemPickerOpen(true)}
          >
            <Text style={[styles.selectText, { color: ink }]}>
              {EMBLEM_OPTIONS.find((o) => o.value === formState.emblem)?.label || '🐍 Viper Snake'}
            </Text>
            <View style={styles.selectChevron}>
              <Text style={[styles.selectChevronGlyph, { color: ink }]}>▾</Text>
            </View>
          </Pressable>
        </View>
      </View>
      <View style={[styles.formFooter, light ? styles.formFooterLight : styles.formFooterDark]}>
        <Text style={[styles.formCost, { color: ink }]}>
          Formation:{' '}
          <Text style={[styles.formCostFree, { color: light ? L.emeraldText : V4.emerald300 }]}>Free</Text>
        </Text>
        <Pressable
          disabled={formBusy}
          onPress={() => onFormSubmit()}
          style={({ pressed }) => [
            styles.formSubmitBtn,
            { backgroundColor: goldBg, borderColor: goldBc },
            formBusy && styles.disabledBtn,
            pressed && styles.pressed,
          ]}
        >
          {formBusy ? (
            <LoaderIcon size={12} color={goldText} />
          ) : (
            <AwardIcon size={12} color={goldText} />
          )}
          <Text style={[styles.formSubmitText, { color: goldText, fontWeight: light ? '800' : '700' }]}>
            Form Syndicate
          </Text>
        </Pressable>
      </View>

      {/* Emblem picker — the native-select dropdown equivalent. */}
      <Modal visible={emblemPickerOpen} transparent animationType="fade" onRequestClose={() => setEmblemPickerOpen(false)}>
        <Pressable style={styles.pickerBackdrop} onPress={() => setEmblemPickerOpen(false)}>
          <Pressable style={[styles.pickerCard, light ? styles.formCardLight : styles.pickerCardDark]}>
            <ScrollView style={{ maxHeight: 320 }}>
              {EMBLEM_OPTIONS.map((o) => (
                <Pressable
                  key={o.value}
                  style={({ pressed }) => [
                    styles.pickerRow,
                    formState.emblem === o.value && (light ? styles.pickerRowActiveLight : styles.pickerRowActiveDark),
                    pressed && styles.pressed,
                  ]}
                  onPress={() => {
                    onFormStateChange((f) => ({ ...f, emblem: o.value }));
                    setEmblemPickerOpen(false);
                  }}
                >
                  <Text style={[styles.pickerRowText, { color: ink }]}>{o.label}</Text>
                  {formState.emblem === o.value ? (
                    <CheckIcon size={12} color={light ? L.amber500 : V4.gold} />
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function makeStyles() {
  const light = getThemeMode() === 'light';
  return StyleSheet.create({
  pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  disabledBtn: { opacity: 0.5 },
  // ── Browse wrapper (web :35): space-y-3 = 12px gaps ──
  browseWrap: { gap: 12 },
  // ── Surfaces (shared input tokens) ──
  surfaceDark: { backgroundColor: '#020618', borderWidth: 1, borderColor: V4.slate800 }, // bg-slate-950 border-slate-800
  surfaceLight: { backgroundColor: L.ivory, borderWidth: 1, borderColor: L.amberBc },
  surfaceLightIvory: { backgroundColor: L.ivory, borderColor: L.amberBc },
  surfaceDarkInput: { backgroundColor: '#020618', borderColor: V4.slate800 },
  // ── Search (web :38-41) — one 30.5px input box ──
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: R.xl, // web rounded-xl = 14
    paddingLeft: 32, // web pl-8
    paddingRight: 10, // web pr-2.5
    paddingVertical: 6, // web py-1.5
  },
  searchIconWrap: { position: 'absolute', left: 10, top: 0, bottom: 0, justifyContent: 'center' }, // web left-2.5 top-1/2
  searchInput: { flex: 1, fontSize: 11, lineHeight: 16.5, padding: 0, margin: 0, minHeight: 16.5 }, // web text-[11px]
  // ── Clan card (web :63): p-2.5 rounded-2xl border bg-slate-950/70
  //    shadow-md flex-col gap-2 ──
  clanCard: {
    borderRadius: R.xxl,
    borderWidth: 1,
    padding: 10, // web p-2.5
    gap: 8, // web gap-2
    boxShadow: light
      ? 'rgba(180,83,9,0.08) 0px 2px 6px -1px, rgba(180,83,9,0.05) 0px 1px 3px 0px'
      : '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)', // web shadow-md
  },
  clanCardDark: { backgroundColor: 'rgba(2,6,24,0.7)' }, // web bg-slate-950/70
  clanCardLight: { backgroundColor: L.ivory }, // light slate-950/70 → ivory (measured)
  clanHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }, // web items-start justify-between gap-2
  clanHeadLeft: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 }, // web gap-2 (mobile)
  clanEmblem: { fontSize: 20, lineHeight: 28 }, // web text-xl (lh 28)
  clanName: { fontSize: 12, lineHeight: 16, fontWeight: '700' }, // web h4 text-xs font-bold
  // Web tag chip (:69): text-[10px] font-mono text-bronze bg-bronze/10
  // border-bronze/30 px-1.5 py-0.5 rounded (bronze renders #5E4420).
  clanTag: {
    fontSize: 10,
    lineHeight: 15,
    fontFamily: monoFamily('400'),
    alignSelf: 'flex-start',
    borderRadius: 4, // web rounded
    paddingHorizontal: 6, // web px-1.5
    paddingVertical: 2, // web py-0.5
  },
  tagStrut: { height: 24, paddingTop: 4 }, // web inline strut: 24px line box, chip paints 4px down
  tagChipDark: { backgroundColor: 'rgba(94,68,32,0.1)', borderWidth: 1, borderColor: 'rgba(94,68,32,0.3)' },
  tagChipLight: { backgroundColor: 'rgba(94,68,32,0.1)', borderWidth: 1, borderColor: 'rgba(94,68,32,0.3)' }, // bronze tints unchanged in light
  requestedBadge: {
    borderRadius: 999, // web rounded-full
    paddingHorizontal: 6, // web px-1.5
    paddingVertical: 2, // web py-0.5
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  requestedBadgeDark: { backgroundColor: 'rgba(254,154,0,0.1)', borderColor: 'rgba(254,154,0,0.4)' }, // amber-500/10 border-/40
  requestedBadgeLight: { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' }, // light amber-100 / amber-300
  requestedText: { fontSize: 9, lineHeight: 15, fontWeight: '700' }, // web text-[9px] font-bold
  clanDesc: { fontSize: 11, lineHeight: 16.5, fontStyle: 'italic' }, // web text-[11px] italic
  // ── Mini stats (web :75-79): grid-cols-3 gap-1.5; tile p-1.5 rounded
  //    bg-slate-900/60 border-slate-800 text-center ──
  miniStats: { flexDirection: 'row', gap: 6 },
  miniStat: {
    flex: 1,
    borderRadius: 4, // web rounded
    padding: 6, // web p-1.5
    alignItems: 'center',
    gap: 2, // web mt-0.5
    borderWidth: 1,
  },
  miniStatDark: { backgroundColor: 'rgba(15,23,43,0.6)', borderColor: V4.slate800 },
  miniStatLight: { backgroundColor: L.white, borderColor: L.amberBc },
  miniStatValue: { fontSize: 10, lineHeight: 15, fontWeight: '400', fontFamily: monoFamily('400'), fontVariant: ['tabular-nums'] }, // web text-[10px] font-mono
  // ── Join state buttons (web :81-95): w-full py-1.5 rounded-lg text-[11px]
  //    font-bold — compact 30.5px rows (the old port used the 48px GoldButton) ──
  stateBtn: {
    width: '100%',
    borderRadius: R.lg, // web rounded-lg = 10
    paddingVertical: 6, // web py-1.5
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6, // web gap-1.5
    borderWidth: 1,
  },
  stateBtnDark: { backgroundColor: '#0F172B', borderColor: V4.slate800 }, // web bg-slate-900 border-slate-800
  stateBtnLight: { backgroundColor: L.white, borderColor: L.amberBc },
  stateBtnTextDisabled: { fontSize: 11, lineHeight: 16.5, fontWeight: '700' }, // web text-[11px] font-bold text-slate-500
  stateBtnRequestedDark: { backgroundColor: 'rgba(254,154,0,0.1)', borderColor: 'rgba(254,154,0,0.4)' },
  stateBtnRequestedLight: { backgroundColor: '#FEF3C7', borderColor: '#FCD34D' },
  requestedBtnText: { fontSize: 11, lineHeight: 16.5, fontWeight: '700' }, // web text-amber-300
  joinBtn: {
    width: '100%',
    borderRadius: R.lg,
    paddingVertical: 6, // web py-1.5
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 6,
    borderWidth: light ? 1 : 0, // dark bg-primary = borderless 28.5px row; light border-amber-600 (measured)
  },
  joinBtnText: { fontSize: 11, lineHeight: 16.5, fontWeight: '700' }, // web text-[11px] font-bold text-primary-foreground
  // ── Empty cards (web :45-54): same box as the mine-tab empty state ──
  emptyCard: {
    alignItems: 'center',
    borderRadius: R.xxl,
    borderWidth: 1,
    padding: 20, // web p-5
    width: '100%',
    alignSelf: 'center',
  },
  emptyCardDark: { backgroundColor: 'rgba(2,6,24,0.6)', borderColor: V4.slate800 },
  emptyCardLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  emptyIcon: { marginBottom: 12 }, // web mb-3
  emptyTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', textAlign: 'center' }, // web h3 text-sm font-bold
  emptyHint: { fontSize: 11, lineHeight: 16.5, textAlign: 'center', marginTop: 8, marginBottom: 16 }, // web mt-2 mb-4
  emptyGoldBtn: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: R.lg, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emptyGoldBtnText: { fontSize: 11, lineHeight: 16.5 },
  // ── Skeleton (web PanelSkeleton: 6 × h-52 rounded-2xl pulse cards) ──
  skeletonCard: {
    height: 208, // web h-52
    borderRadius: R.xxl,
    borderWidth: 1,
    marginBottom: 12, // web space-y-3
  },
  // ── Form card (web :110): p-3 rounded-2xl border-slate-800
  //    bg-slate-950/60 shadow-md; light = ivory + amber-200 ──
  formCard: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 576, // web max-w-xl
    borderRadius: R.xxl,
    borderWidth: 1,
    padding: 12, // web p-3
    gap: 12, // web title mb-3 + space-y-3
    boxShadow: light
      ? 'rgba(180,83,9,0.08) 0px 2px 6px -1px, rgba(180,83,9,0.05) 0px 1px 3px 0px'
      : '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)',
  },
  formCardDark: { backgroundColor: 'rgba(2,6,24,0.6)', borderColor: V4.slate800 },
  formCardLight: { backgroundColor: L.ivory, borderColor: L.amberBc },
  formTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 }, // web flex items-center gap-2
  formTitle: { fontSize: 14, lineHeight: 20, fontWeight: '900', flex: 1 }, // web text-sm font-black
  formFields: { gap: 12 }, // web space-y-3
  // Web inputs (:113-116): rounded-lg px-2.5 py-1.5 text-[11px]
  input: {
    borderWidth: 1,
    borderRadius: R.lg, // web rounded-lg = 10
    paddingHorizontal: 10, // web px-2.5
    paddingVertical: 6, // web py-1.5
    fontSize: 11, // web text-[11px]
    lineHeight: 16.5,
    marginTop: 4, // web label mb-1
  },
  // Web emblem <select> (:116): same box, h 30 (measured), label + chevron.
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: R.lg,
    paddingHorizontal: 10,
    height: 30,
    marginTop: 4,
  },
  selectText: { fontSize: 11, lineHeight: 16 },
  selectChevron: { paddingRight: 2 },
  selectChevronGlyph: { fontSize: 10, lineHeight: 12 },
  formFooter: {
    borderTopWidth: 1,
    paddingTop: 12, // web pt-3
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  formFooterDark: { borderTopColor: V4.slate800 },
  formFooterLight: { borderTopColor: L.amberBc },
  formCost: { fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily('400'), flexShrink: 1 }, // web text-[11px] font-mono
  formCostFree: { fontWeight: '700' }, // web text-emerald-300 font-bold
  // Web submit (:119): px-3 py-2 rounded-lg text-[11px] font-bold gap-1.5
  formSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6, // web gap-1.5
    paddingHorizontal: 12, // web px-3
    paddingVertical: 8, // web py-2
    borderRadius: R.lg,
    borderWidth: light ? 1 : 0, // dark bg-primary borderless (32.5px); light border-amber-600 (34.5px)
  },
  formSubmitText: { fontSize: 11, lineHeight: 16.5 },
  // ── Emblem picker modal (native-select dropdown twin) ──
  pickerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  pickerCardDark: { backgroundColor: '#0F172B', borderColor: '#314158' },
  pickerCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 8,
    gap: 2,
    width: '100%',
    maxWidth: 448,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
  },
  pickerRowActiveDark: { backgroundColor: 'rgba(165,129,0,0.2)' },
  pickerRowActiveLight: { backgroundColor: 'rgba(245,163,62,0.2)' },
  pickerRowText: { fontSize: 12, lineHeight: 16, fontWeight: '700' },
  });
}

export default ClanBrowse;
