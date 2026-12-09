// ============================================================================
// ClipsPanel.tsx — community highlights feed (1:1 port of the web panel)
// ============================================================================
// Port of venom-arena-client/src/components/panels/clip-showcase.tsx + clips/*,
// wired to the REAL server contracts (FIX-4 — previous draft sent invented
// enums: sort=new|top, vote:1, platform twitch/tiktok → every vote 400'd).
//
// Endpoint matrix (enums verbatim from the server routes):
//   GET  /api/clips?limit&offset&sort=newest|oldest|upvotes
//        &type=match-card|user-clip&platform=youtube|youtube-shorts|instagram
//        &search=<query>&player=<userTag>&pending=true
//        → { clips: Clip[], total }
//        (pending=true requires player + session → My Clips incl. pending)
//   GET  /api/clips/featured → { clip: Clip | null }
//   POST /api/clips/vote { clipId, vote: 'like' | 'dislike' }
//        → { ok, upvotes, downvotes, myVote }  (toggle-undo server-side)
//   POST /api/clips { title, description, platform: 'YouTube'|'YouTube Shorts'|
//        'Instagram', url, chipsExtracted, kills, arenaName, tags: ['Community'] }
//        → { ok, id, status, message }
//   GET  /api/stats/live → { today: { totalMatches, extractions, chipsEarned,
//        kills }, totalPlayers, topTodayClip | null }   (live stats header)
//
// Platform taxonomy (server DB values): 'YouTube' | 'YouTube Shorts' |
// 'Instagram' (+ legacy 'other'; match cards use cardType='match-card').
// Filter params use the wire values youtube|youtube-shorts|instagram.
//
// Native adaptations (everything else is web parity):
//  • Web's <select> sort dropdown → Newest / Oldest / Most Upvoted chips.
//  • Web's horizontal ScrollRow → horizontal ScrollView (no nested vertical
//    ScrollView — HomeScreen owns the vertical scroll).
//  • Web's lucide icons → lucide-geometry SVGs from @/lib/icons (tabs, section
//    rows, votes, ticker) + unicode glyphs for in-copy emoji (STN-11 parity).
//  • Web "Profile" inspect button on cards is omitted (player inspector needs
//    prop drilling from HomeScreen — out of FIX-4 scope).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Pressable,
  TextInput,
  StyleSheet,
  ScrollView,
  Image,
  Linking,
  Modal,
  ActivityIndicator,
  type ViewProps,
  type TextStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import {
  theme,
  Panel,
  MicroLabel,
  GhostButton,
  Loading,
  useStyles,
  getThemeMode,
} from '@/components/ui';
import {
  FilmIcon,
  FlameIcon,
  ClockIcon,
  PlusIcon,
  SmartphoneIcon,
  TrophyIcon,
  ThumbsUpIcon,
  ThumbsDownIcon,
  ZapIcon,
  UsersIcon,
  Grid3X3Icon,
  YoutubeIcon,
  InstagramIcon,
  XIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronDownIcon,
  UserIcon,
} from '@/lib/icons';
import { formatChipsIndian, fmtChipsIndian } from '@/lib/format-chips';
import { countryFlag } from '@/lib/game-config';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import { useAuth } from '@/state/AuthProvider';
import { sansFamily, monoFamily } from '@/lib/fonts';

// ── Tailwind v4 exact palette (live-probed on www.naagmoney.com 2026-11-25) ──
// The site renders Tailwind v4 oklch colors whose sRGB output differs from the
// app's v3 tokens, so this panel pins the probed dark values below and the
// site's html.light overrides for light mode. Verified via getComputedStyle
// canvas conversion AND screenshot pixel sampling (they agree exactly).
const isLight = () => getThemeMode() === 'light';
function cx(dark: string, light: string): string;
function cx(dark: string[], light: string[]): string[];
function cx(dark: string | string[], light: string | string[]): string | string[] {
  return isLight() ? light : dark;
}
const V4 = {
  slate200: '#E2E8F0',
  slate300: '#CAD5E2',
  slate400: '#90A1B9',
  slate500: '#62748E',
  slate600: '#45556C',
  slate700: '#314158',
  slate800: '#1D293D',
  slate900: '#0F172B',
  slate950: '#020618',
  red300: '#FFA2A2',
  red400: '#FF6467',
  red500: '#FA263A',
  red600: '#E7000B',
  amber300: '#FFD230',
  amber400: '#FFB900',
  emerald300: '#5EE9B5',
  emerald400: '#00D492',
  emerald500: '#00B674',
  info: '#47576D',
  bronze: '#5E4420',
};
// Light-mode flips (site globals.css html.light block, live-probed).
const L4 = {
  red600: '#DC2626',
  redText: '#B91C1C',
  amberText: '#B45309',
  emeraldText: '#047857',
  info: '#0369A1',
  pillBg: '#F8FAFC',
  cardBg: '#FFFFFF',
  cardBorder: '#FDE68A',
  warmBg: '#FEF8EE',
  chipBg: '#FEF2F2',
  chipBorder: '#FCA5A5',
  emeraldChipBg: '#ECFDF5',
  emeraldChipBorder: '#6EE7B7',
  body: '#0F172A',
  softText: '#1E293B',
};

// ── Types ─────────────────────────────────────────────────────────────────────

type SortOption = 'newest' | 'oldest' | 'upvotes';
type FilterType = 'all' | 'match-card' | 'youtube' | 'youtube-shorts' | 'instagram';
type ExpandableSection = 'youtube' | 'youtube-shorts' | 'instagram' | 'match-card';
type VoteValue = 'like' | 'dislike';
type SubmitPlatform = 'YouTube' | 'YouTube Shorts' | 'Instagram';

interface ClipPlayer {
  name: string;
  userTag: string;
  country: string;
  level: number;
  clanTag: string | null;
}

interface ClipMatchData {
  outcome: string;
  chipsLost: number;
  snakeLength: number;
  durationSec: number;
  isOnline: boolean;
}

interface Clip {
  id: string;
  title: string;
  description: string;
  platform: string;
  url: string;
  thumbnailUrl: string | null;
  chipsExtracted: number;
  kills: number;
  arenaName: string;
  tags: string[];
  likes: number;
  dislikes: number;
  featured: boolean;
  cardType: string;
  status: string;
  matchData: ClipMatchData | null;
  createdAt: string;
  player: ClipPlayer;
  myVote: VoteValue | null;
}

interface LiveStats {
  today: { totalMatches: number; extractions: number; chipsEarned: number; kills: number };
  totalPlayers: number;
  topTodayClip: {
    id: string;
    title: string;
    chipsExtracted: number;
    kills: number;
    arenaName: string;
    player: { name: string; userTag: string };
  } | null;
}

interface UploadForm {
  title: string;
  description: string;
  platform: SubmitPlatform;
  chips: string;
  kills: string;
  arenaName: string;
  url: string;
}

interface CardProps {
  clip: Clip;
  onVote?: (c: Clip, v: VoteValue) => void;
  /** Open the clip creator's public dossier (web VideoCard/FeedItem parity). */
  onInspect?: (c: Clip) => void;
  canVote: boolean;
}

// ── Constants (labels verbatim from the web panel) ────────────────────────────

const SORT_OPTIONS: Array<{ id: SortOption; label: string }> = [
  { id: 'newest', label: 'Newest' },
  { id: 'oldest', label: 'Oldest' },
  { id: 'upvotes', label: 'Most Upvoted' },
];

const FILTER_TABS: Array<{ id: FilterType; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'match-card', label: 'Matches' },
  { id: 'youtube', label: 'Videos' },
  { id: 'youtube-shorts', label: 'Shorts' },
  { id: 'instagram', label: 'Reels' },
];

const SECTION_LABEL: Record<ExpandableSection, string> = {
  youtube: 'YouTube Videos',
  'youtube-shorts': 'YouTube Shorts',
  instagram: 'Instagram Reels',
  'match-card': 'Match Cards',
};

const SUBMIT_PLATFORMS: Array<{ id: SubmitPlatform; label: string }> = [
  { id: 'YouTube', label: 'YouTube Video' },
  { id: 'YouTube Shorts', label: 'YouTube Shorts' },
  { id: 'Instagram', label: 'Instagram Reels' },
];

const PAGE_SIZES = [25, 50, 100, 250];
const DEFAULT_PAGE_SIZE = 25;
const PREVIEW_LIMIT = 12;
const EXPANDED_PER_PAGE = 20;
const EMPTY_FORM: UploadForm = {
  title: '',
  description: '',
  platform: 'YouTube',
  chips: '',
  kills: '',
  arenaName: '',
  url: '',
};

// ── Defensive helpers ─────────────────────────────────────────────────────────

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

/** Port of web lib/date-utils timeAgo(). */
function timeAgo(date: string): string {
  const then = new Date(date).getTime();
  if (!isFinite(then)) return '';
  const diff = Math.max(0, Date.now() - then);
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

/** Hermes-safe en-US grouping (deterministic, no Intl). */
function fmtNum(n: number): string {
  const s = String(Math.max(0, Math.floor(n)));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Port of web match-card-visual formatDuration(). */
function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function parseClip(raw: unknown): Clip | null {
  if (!isObj(raw) || typeof raw.id !== 'string' || raw.id.length === 0) return null;
  const p = isObj(raw.player) ? raw.player : {};
  const md = isObj(raw.matchData) ? raw.matchData : null;
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((t): t is string => typeof t === 'string') : [];
  return {
    id: raw.id,
    title: str(raw.title, 'Untitled clip'),
    description: str(raw.description),
    platform: str(raw.platform, 'other'),
    url: str(raw.url),
    thumbnailUrl: typeof raw.thumbnailUrl === 'string' && raw.thumbnailUrl.length > 0 ? raw.thumbnailUrl : null,
    chipsExtracted: num(raw.chipsExtracted),
    kills: num(raw.kills),
    arenaName: str(raw.arenaName),
    tags,
    likes: num(raw.likes),
    dislikes: num(raw.dislikes),
    featured: raw.featured === true,
    cardType: str(raw.cardType, 'user-clip'),
    status: str(raw.status, 'pending'),
    matchData: md
      ? {
          outcome: str(md.outcome, 'extract'),
          chipsLost: num(md.chipsLost),
          snakeLength: num(md.snakeLength),
          durationSec: num(md.durationSec),
          isOnline: md.isOnline === true,
        }
      : null,
    createdAt: str(raw.createdAt),
    player: {
      name: str(p.name, 'Unknown'),
      userTag: str(p.userTag, '—'),
      country: str(p.country),
      level: num(p.level),
      clanTag: typeof p.clanTag === 'string' && p.clanTag.length > 0 ? p.clanTag : null,
    },
    myVote: raw.myVote === 'like' || raw.myVote === 'dislike' ? raw.myVote : null,
  };
}

function parseClipList(data: unknown): { clips: Clip[]; total: number } {
  const arr = isObj(data) && Array.isArray(data.clips) ? data.clips : [];
  const clips = arr.map(parseClip).filter((c): c is Clip => c !== null);
  const total =
    isObj(data) && typeof data.total === 'number' && isFinite(data.total) ? data.total : clips.length;
  return { clips, total };
}

function parseLiveStats(data: unknown): LiveStats | null {
  if (!isObj(data) || !isObj(data.today)) return null;
  const t = data.today;
  const topObj = isObj(data.topTodayClip) ? data.topTodayClip : null;
  const topRawId = topObj && typeof topObj.id === 'string' ? topObj.id : null;
  const topPlayer = topObj && isObj(topObj.player) ? topObj.player : {};
  return {
    today: {
      totalMatches: num(t.totalMatches),
      extractions: num(t.extractions),
      chipsEarned: num(t.chipsEarned),
      kills: num(t.kills),
    },
    totalPlayers: num(data.totalPlayers),
    topTodayClip: topObj && topRawId !== null
      ? {
          id: topRawId,
          title: str(topObj.title),
          chipsExtracted: num(topObj.chipsExtracted),
          kills: num(topObj.kills),
          arenaName: str(topObj.arenaName),
          player: { name: str(topPlayer.name, 'Unknown'), userTag: str(topPlayer.userTag) },
        }
      : null,
  };
}

/** Server platform value → badge label + dark-gold tone (red/rose/pink → danger). */
function platformBadge(p: string): { label: string; tone: 'gold' | 'green' | 'red' | 'muted' } {
  const key = p.toLowerCase();
  if (key.includes('shorts')) return { label: 'SHORTS', tone: 'red' };
  if (key.includes('youtube')) return { label: 'YOUTUBE', tone: 'red' };
  if (key.includes('instagram')) return { label: 'REELS', tone: 'red' };
  if (key.includes('match-card')) return { label: 'MATCH CARD', tone: 'gold' };
  return { label: 'CLIP', tone: 'muted' };
}

function openClipUrl(url: string): void {
  if (url.length === 0) return;
  void Linking.openURL(url).catch(() => undefined);
}

// ── Small shared pieces ───────────────────────────────────────────────────────

/** Port of web StatusTag — why a clip isn't public yet (My Clips view). */
function StatusTag({ status }: { status: string }) {
  const styles = useStyles(makeStyles);
  if (status === 'approved') return null;
  const pending = status !== 'rejected'; // treat unknown/legacy as pending
  return (
    <View style={[styles.statusTag, pending ? styles.statusPending : styles.statusRejected]}>
      <Text style={[styles.statusTagText, { color: pending ? theme.amber300 : theme.red300 }]}>
        {pending ? 'Pending review' : 'Rejected'}
      </Text>
    </View>
  );
}

/** Web card vote row — like/dislike with counts, toggle handled optimistically.
    Feed icons = w-3.5 (14px); idle text-slate-500 (#62748E v4), active
    emerald-400 / red-400 (#00D492 / #FF6467 v4). */
function VoteRow({ clip, onVote, canVote }: { clip: Clip; onVote: (c: Clip, v: VoteValue) => void; canVote: boolean }) {
  const styles = useStyles(makeStyles);
  const likeColor = clip.myVote === 'like' ? cx(V4.emerald400, L4.emeraldText) : cx(V4.slate500, L4.softText);
  const dislikeColor = clip.myVote === 'dislike' ? cx(V4.red400, L4.redText) : cx(V4.slate500, L4.softText);
  return (
    <View style={styles.voteRow}>
      <Pressable
        onPress={canVote ? () => onVote(clip, 'like') : undefined}
        disabled={!canVote}
        hitSlop={6}
        style={({ pressed }) => [styles.voteBtn, !canVote && styles.voteDisabled, pressed && styles.pressed]}
      >
        <View style={styles.voteBtnInner}>
          <ThumbsUpIcon size={14} color={likeColor} />
          <Text style={[styles.voteText, { color: likeColor }]}>{fmtNum(clip.likes)}</Text>
        </View>
      </Pressable>
      <Pressable
        onPress={canVote ? () => onVote(clip, 'dislike') : undefined}
        disabled={!canVote}
        hitSlop={6}
        style={({ pressed }) => [styles.voteBtn, !canVote && styles.voteDisabled, pressed && styles.pressed]}
      >
        <View style={styles.voteBtnInner}>
          <ThumbsDownIcon size={14} color={dislikeColor} />
          <Text style={[styles.voteText, { color: dislikeColor }]}>{fmtNum(clip.dislikes)}</Text>
        </View>
      </Pressable>
    </View>
  );
}

function ClipThumb({ clip, tall }: { clip: Clip; tall?: boolean }) {
  const styles = useStyles(makeStyles);
  const badge = platformBadge(clip.platform);
  return (
    <View style={[styles.thumb, tall ? styles.thumbTall : null]}>
      {clip.thumbnailUrl ? (
        <Image source={{ uri: clip.thumbnailUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : (
        <View style={styles.thumbFallback}>
          <Text style={styles.thumbGlyph}>{badge.tone === 'red' ? '▶' : '🎬'}</Text>
        </View>
      )}
      {clip.chipsExtracted > 0 ? (
        <View style={styles.thumbChip}>
          <Text style={styles.thumbChipText}>💰{fmtChipsIndian(clip.chipsExtracted)}</Text>
        </View>
      ) : null}
    </View>
  );
}

// ── Video Card: Horizontal (YouTube Videos) ───────────────────────────────────

function VideoCardHorizontal({ clip, onVote, onInspect, canVote, style }: CardProps & { style?: ViewProps['style'] }) {
  const styles = useStyles(makeStyles);
  return (
    <Panel style={[styles.card, style]}>
      <Pressable
        onPress={clip.url.length > 0 ? () => openClipUrl(clip.url) : undefined}
        disabled={clip.url.length === 0}
      >
        <View style={styles.hCardRow}>
          <ClipThumb clip={clip} />
          <View style={styles.hCardInfo}>
            <Text style={styles.cardTitle} numberOfLines={2}>
              {clip.title}
            </Text>
            {clip.description.length > 0 ? (
              <Text style={styles.cardDesc} numberOfLines={1}>
                {clip.description}
              </Text>
            ) : null}
            <View style={styles.cardMetaRow}>
              <Text style={styles.cardPlayer} numberOfLines={1}>
                {clip.player.name}
              </Text>
              {clip.createdAt ? <Text style={styles.cardTime}>· {timeAgo(clip.createdAt)}</Text> : null}
              <StatusTag status={clip.status} />
            </View>
          </View>
        </View>
      </Pressable>
      {onVote || onInspect ? (
        <>
          <View style={styles.cardVoteDivider} />
          <View style={styles.cardFooterRow}>
            {onVote ? <VoteRow clip={clip} onVote={onVote} canVote={canVote} /> : null}
            {/* Creator → dossier (web clip-showcase.tsx:1035 "Profile") */}
            {onInspect ? (
              <Pressable
                onPress={() => onInspect(clip)}
                accessibilityLabel="View profile"
                hitSlop={6}
                style={({ pressed }) => [styles.profileBtn, pressed && styles.pressed]}
              >
                <Text style={styles.profileBtnText}>👤 Profile</Text>
              </Pressable>
            ) : null}
          </View>
        </>
      ) : null}
    </Panel>
  );
}

// ── Video Card: Vertical (Shorts & Reels) ─────────────────────────────────────

function VideoCardVertical({ clip, onVote, onInspect, canVote, style }: CardProps & { style?: ViewProps['style'] }) {
  const styles = useStyles(makeStyles);
  return (
    <Panel style={[styles.vCard, style]}>
      <Pressable
        onPress={clip.url.length > 0 ? () => openClipUrl(clip.url) : undefined}
        disabled={clip.url.length === 0}
      >
        <ClipThumb clip={clip} tall />
      </Pressable>
      <Text style={styles.vCardTitle} numberOfLines={2}>
        {clip.title}
      </Text>
      {clip.description.length > 0 ? (
        <Text style={styles.vCardDesc} numberOfLines={1}>
          {clip.description}
        </Text>
      ) : null}
      <View style={styles.vCardMetaRow}>
        {clip.createdAt ? <Text style={styles.cardTime}>{timeAgo(clip.createdAt)}</Text> : null}
        <StatusTag status={clip.status} />
      </View>
      {onVote || onInspect ? (
        <>
          <View style={styles.cardVoteDivider} />
          <View style={styles.cardFooterRow}>
            {onVote ? <VoteRow clip={clip} onVote={onVote} canVote={canVote} /> : null}
            {/* Creator → dossier (web clip-showcase.tsx:1084 "Profile") */}
            {onInspect ? (
              <Pressable
                onPress={() => onInspect(clip)}
                accessibilityLabel="View profile"
                hitSlop={6}
                style={({ pressed }) => [styles.profileBtn, pressed && styles.pressed]}
              >
                <Text style={styles.profileBtnText}>👤 Profile</Text>
              </Pressable>
            ) : null}
          </View>
        </>
      ) : null}
    </Panel>
  );
}

// ── Match Card feed item (native MatchCardVisual compact equivalent) ─────────

function StatPill({ icon, label, value, tone }: { icon: string; label: string; value: string; tone: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.statPill}>
      <Text style={styles.statPillIcon}>{icon}</Text>
      <Text style={[styles.statPillValue, { color: tone }]}>{value}</Text>
      <Text style={styles.statPillLabel}>{label}</Text>
    </View>
  );
}

function MatchCardItem({ clip, onVote, onInspect, canVote, showHeader = true }: CardProps & { showHeader?: boolean }) {
  const styles = useStyles(makeStyles);
  const md = clip.matchData;
  const isWin = md ? md.outcome === 'extract' : true;
  // Header identity block (flag + name) — web FeedItem wires it to the
  // player inspector (clip-showcase.tsx:937).
  const identity = (
    <>
      <Text style={styles.feedFlag}>{countryFlag(clip.player.country)}</Text>
      <View style={styles.feedIdentity}>
        <View style={styles.feedNameRow}>
          <Text style={styles.feedName}>{clip.player.name}</Text>
          {clip.player.clanTag ? (
            /* CL3 (web clip-showcase.tsx:942): boxed chip — bg-red-500/10
                border-red-500/20 px-1 py-0.5 rounded. */
            <View style={styles.feedClanChip}>
              <Text style={styles.feedClan}>[{clip.player.clanTag}]</Text>
            </View>
          ) : null}
          <StatusTag status={clip.status} />
        </View>
        <Text style={styles.feedSub}>
          #{clip.player.userTag}
          {clip.createdAt ? ` · ${timeAgo(clip.createdAt)}` : ''}
        </Text>
      </View>
    </>
  );
  return (
    <View>
      {showHeader ? (
        <View style={styles.feedHeader}>
          {onInspect ? (
            <Pressable
              onPress={() => onInspect(clip)}
              accessibilityLabel="View profile"
              style={({ pressed }) => [styles.feedInspectBtn, pressed && styles.pressed]}
            >
              {identity}
            </Pressable>
          ) : (
            identity
          )}
          {clip.tags.length > 0 ? (
            <View style={styles.feedTags}>
              {clip.tags.slice(0, 2).map((t, i) => (
                <View key={`${t}-${i}`} style={styles.tagChip}>
                  <Text style={styles.tagChipText}>#{t}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      {/* Match card visual (web match-card-visual.tsx compact): rounded-2xl
          border-slate-800/60 + diagonal slate gradient + 6px outcome stripe */}
      <Panel style={[styles.matchCard, { backgroundColor: cx('rgba(2,6,24,0.8)', L4.cardBg), borderColor: cx('rgba(29,41,61,0.6)', L4.cardBorder) }]}>
        <LinearGradient
          colors={cx(['#020618', '#0F172B', '#020618'], ['#FEF8EE', '#FFFFFF', '#FEF8EE']) as [string, string, string]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {/* Web stripe h-1.5 bg-gradient-to-r (theme-independent, probed) */}
        <LinearGradient
          colors={(isWin ? ['#009966', '#00D492'] : ['#C2000A', '#FA263A']) as [string, string]}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={styles.matchStrip}
        />
        <View style={styles.matchBody}>
          <View style={styles.matchArenaRow}>
            <Text style={styles.matchArena} numberOfLines={1}>
              {md?.isOnline ? '🌐' : '🎮'} {clip.arenaName || 'Unknown Arena'}
            </Text>
            <View style={[styles.outcomeBadge, { backgroundColor: isWin ? cx('rgba(0,182,116,0.1)', L4.emeraldChipBg) : cx('rgba(250,38,58,0.1)', L4.chipBg), borderColor: isWin ? cx('rgba(0,182,116,0.3)', L4.emeraldChipBorder) : cx('rgba(250,38,58,0.3)', L4.chipBorder) }]}>
              <Text style={[styles.outcomeText, { color: isWin ? cx(V4.emerald300, L4.emeraldText) : cx(V4.red300, L4.redText) }]}>
                {isWin ? '✅ Extracted' : '💀 Eliminated'}
              </Text>
            </View>
          </View>
          <View style={styles.matchPlayerRow}>
            <Text style={styles.feedFlagLg}>{countryFlag(clip.player.country)}</Text>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.feedNameRow}>
                <Text style={styles.feedName}>{clip.player.name}</Text>
                {clip.player.clanTag ? (
                  /* Web: px-1.5 py-0.5 rounded — red-400 text on red-500/10 */
                  <View style={styles.feedClanChipLg}>
                    <Text style={styles.feedClan}>[{clip.player.clanTag}]</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.feedSub}>
                #{clip.player.userTag} · LVL {clip.player.level}
              </Text>
            </View>
          </View>
          <View style={styles.statGrid}>
            <StatPill
              icon="💰"
              label={isWin ? 'Earned' : 'Lost'}
              value={`${isWin ? '+' : '-'}${formatChipsIndian(isWin ? clip.chipsExtracted : (md?.chipsLost ?? 0))}`}
              tone={isWin ? V4.emerald400 : V4.red400}
            />
            <StatPill icon="💀" label="Kills" value={String(clip.kills)} tone={V4.amber400} />
            <StatPill icon="🐍" label="Length" value={String(md?.snakeLength ?? 0)} tone={V4.info} />
            <StatPill icon="⏱️" label="Time" value={formatDuration(md?.durationSec ?? 0)} tone={V4.bronze} />
          </View>
          <View style={styles.matchFooter}>
            <Text style={styles.matchBrand}>NAAGMONEY</Text>
            <View style={styles.matchUpvotesRow}>
              <Text style={styles.matchUpvotesFire}>🔥</Text>
              <Text style={styles.matchUpvotes}>{fmtNum(clip.likes)}</Text>
            </View>
          </View>
        </View>
      </Panel>
      {onVote || onInspect ? (
        /* Web FeedItem vote row: gap-3 px-1, ALL left-aligned (Profile rides
            right after the vote buttons, no ml-auto) */
        <View style={styles.feedVoteRow}>
          {onVote ? <VoteRow clip={clip} onVote={onVote} canVote={canVote} /> : null}
          {onInspect ? (
            <Pressable
              onPress={() => onInspect(clip)}
              accessibilityLabel="View profile"
              hitSlop={6}
              style={({ pressed }) => [styles.profileBtn, pressed && styles.pressed]}
            >
              <UserIcon size={14} color={cx(V4.slate500, L4.softText)} />
              <Text style={styles.feedProfileText}>Profile</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {showHeader ? <View style={styles.feedDivider} /> : null}
    </View>
  );
}

// ── Empty state for platform tabs ─────────────────────────────────────────────

function PlatformEmpty({ label }: { label: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.platformEmpty}>
      {/* CL9 (web clip-showcase.tsx:1093-1099): lucide Film text-slate-700 —
          no 🎬 emoji. */}
      <FilmIcon size={24} color="#334155" />
      <Text style={styles.platformEmptyText}>No {label} yet</Text>
    </View>
  );
}

// ── Horizontal scroll section row (web ScrollRow — arrows omitted on touch) ───

function SectionRow({
  label,
  icon,
  showViewAll,
  onViewAll,
  children,
}: {
  label: string;
  /** Section glyph (web ScrollRow icon: Youtube/Smartphone/Instagram/Trophy). */
  icon?: React.ReactNode;
  showViewAll: boolean;
  onViewAll: () => void;
  children: React.ReactNode;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.sectionRow}>
      <View style={styles.sectionHeaderRow}>
        <View style={styles.sectionTitleRow}>
          {icon}
          <Text style={styles.sectionLabel}>{label}</Text>
        </View>
        {showViewAll ? (
          <Pressable onPress={onViewAll} hitSlop={6} style={({ pressed }) => [styles.viewAllBtn, pressed && styles.pressed]}>
            <Text style={styles.viewAll}>View All</Text>
            <ChevronRightIcon size={12} color={cx(V4.red400, L4.redText)} />
          </Pressable>
        ) : null}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
        {children}
        {/* Trailing dashed "View All" tile (web ScrollRow ≥ PREVIEW_LIMIT items) */}
        {showViewAll ? (
          <Pressable
            onPress={onViewAll}
            accessibilityLabel={`View all ${label}`}
            style={({ pressed }) => [styles.viewAllTile, pressed && styles.pressed]}
          >
            <Grid3X3Icon size={16} color="#64748B" />
            <Text style={styles.viewAllTileText}>View All</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

// ── "How It Works" guide (verbatim web GuideSteps copy) ───────────────────────

function StepCard({ step, icon, title, desc }: { step: string; icon: React.ReactNode; title: string; desc: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.stepCard}>
      {icon}
      <Text style={styles.stepNum}>STEP {step}</Text>
      <Text style={styles.stepTitle}>{title}</Text>
      <Text style={styles.stepDesc}>{desc}</Text>
    </View>
  );
}

function GuideSteps({ isLoggedIn, onOpenUpload }: { isLoggedIn: boolean; onOpenUpload: () => void }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={{ gap: 10 }}>
      {/* 1-col stack on mobile (web grid grid-cols-1 sm:grid-cols-3) */}
      <View style={styles.stepRow}>
        <StepCard
          step="1"
          icon={<FilmIcon size={12} color="#F87171" />}
          title="Play Matches"
          desc="Extraction with 5K+ chips banked or 3+ kills — or a 5+ kill fight — auto-generates a Match Card"
        />
        <StepCard
          step="2"
          icon={<SmartphoneIcon size={12} color="#FBBF24" />}
          title="Record & Upload"
          desc="Record gameplay, upload to YouTube/Instagram, paste the link here"
        />
        <StepCard
          step="3"
          icon={<TrophyIcon size={12} color="#34D399" />}
          title="Get Featured"
          desc="Top-voted clips, the best daily Match Card, and admin picks all compete for the Top Play spotlight"
        />
      </View>
      <View style={styles.guideBox}>
        <Text style={styles.guideBoxTitle}>What appears in Highlights?</Text>
        <Text style={styles.guideLine}>
          <Text style={styles.guideCheck}>✓ </Text>
          <Text style={styles.guideLead}>Match Cards</Text> — Auto-generated stat cards from impressive matches
        </Text>
        <Text style={styles.guideLine}>
          <Text style={styles.guideCheck}>✓ </Text>
          <Text style={styles.guideLead}>Video Clips</Text> — Community-submitted gameplay from YouTube, YouTube
          Shorts, and Instagram Reels
        </Text>
        <Text style={styles.guideLine}>
          <Text style={styles.guideCheck}>✓ </Text>
          <Text style={styles.guideLead}>Top Play</Text> — Admin pick, today's best Match Card, or the most-upvoted
          clip takes the spotlight
        </Text>
      </View>
      <View style={styles.guideBox}>
        <Text style={styles.guideBoxTitle}>Community Guidelines</Text>
        <Text style={styles.guideLine}>All user-submitted clips are reviewed by admins before going live</Text>
        <Text style={styles.guideLine}>Only NaagMoney gameplay — no obscene, abusive, or off-topic content</Text>
        <Text style={styles.guideLine}>Match Cards appear instantly, video clips need review</Text>
      </View>
      {isLoggedIn ? (
        <Pressable
          onPress={onOpenUpload}
          style={({ pressed }) => [styles.shareFirstBtn, pressed && styles.pressed]}
        >
          <PlusIcon size={12} color="#FFFFFF" />
          <Text style={styles.shareFirstText}>Share Your First Clip</Text>
        </Pressable>
      ) : (
        <Text style={styles.guideSignIn}>Sign in to submit your own gameplay highlights</Text>
      )}
    </View>
  );
}

/** Web UploadGuide — doubles as the empty state AND the on-error guide. */
function UploadGuide({ isLoggedIn, onOpenUpload }: { isLoggedIn: boolean; onOpenUpload: () => void }) {
  const styles = useStyles(makeStyles);
  return (
    <Panel style={styles.guide}>
      {/* CL4 (web clip-showcase.tsx:374-378): 48px rounded-2xl tile —
          bg-gradient-to-br from-red-600/20 to-amber-600/20 border-red-500/20
          with the Flame icon inside (text-red-400). */}
      <View style={styles.guideTile}>
        <LinearGradient
          colors={['rgba(220,38,38,0.2)', 'rgba(217,119,6,0.2)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <FlameIcon size={24} color="#F87171" />
      </View>
      <Text style={styles.guideTitle}>Highlights Feed</Text>
      <Text style={styles.guideBody}>
        The best NaagMoney plays, clutch extractions, and community clips all in one place. Scroll through top plays,
        upvote your favorites, and share your own legendary moments!
      </Text>
      <GuideSteps isLoggedIn={isLoggedIn} onOpenUpload={onOpenUpload} />
    </Panel>
  );
}

// ── Live stats ticker (port of web StatChip row fed by GET /api/stats/live) ───

function TickerStat({ icon, value }: { icon: string; value: string; label?: string }) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.tickerStat}>
      <Text style={styles.tickerIcon}>{icon}</Text>
      <Text style={styles.tickerValue}>{value}</Text>
      {/* Web StatChip label = hidden sm:inline → icon+value only at phone width */}
    </View>
  );
}

// ── Pagination (web Pagination: Showing X–Y of Z + Per page + Page X of Y) ────

function Pagination({
  page,
  pageSize,
  total,
  showSizes,
  onPageChange,
  onPageSizeChange,
}: {
  page: number; // 1-based
  pageSize: number;
  total: number;
  showSizes: boolean;
  onPageChange: (p: number) => void;
  onPageSizeChange?: (s: number) => void;
}) {
  const styles = useStyles(makeStyles);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, total);
  const [pageInput, setPageInput] = useState(String(safePage));
  const [sizesOpen, setSizesOpen] = useState(false);
  useEffect(() => {
    setPageInput(String(safePage));
  }, [safePage]);

  function commitPageInput() {
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && n >= 1 && n <= totalPages) onPageChange(n);
    else setPageInput(String(safePage));
  }

  return (
    /* Web ui/pagination: flex-wrap justify-between px-4 py-2.5 border-t
        border-slate-800/60 bg-slate-950/40 — wraps to 2 rows at phone width */
    <View style={styles.pagWrap}>
      <View style={styles.pagLeft}>
        <Text style={styles.pagRange}>
          {total === 0 ? 'No items' : `Showing ${fmtNum(startItem)}–${fmtNum(endItem)} of ${fmtNum(total)}`}
        </Text>
        <Text style={styles.pagSep}>|</Text>
        {showSizes && onPageSizeChange ? (
          <View style={styles.pagSizeRow}>
            <Text style={styles.pagLabelText}>Per page</Text>
            <Pressable
              accessibilityLabel="Per page"
              onPress={() => setSizesOpen((v) => !v)}
              style={({ pressed }) => [styles.pagSelect, pressed && styles.pressed]}
            >
              <Text style={styles.pagSelectText}>{pageSize}</Text>
              <ChevronDownIcon size={10} color="#FFFFFF" />
            </Pressable>
          </View>
        ) : null}
      </View>
      {showSizes && onPageSizeChange && sizesOpen ? (
        <View style={styles.pagSizesSheet}>
          {PAGE_SIZES.map((opt) => (
            <Pressable
              key={opt}
              onPress={() => {
                setSizesOpen(false);
                if (opt !== pageSize) {
                  playSfx('click');
                  onPageSizeChange(opt);
                }
              }}
              style={({ pressed }) => [styles.pagSizeOpt, pageSize === opt ? styles.pagSizeOptActive : null, pressed && styles.pressed]}
            >
              <Text style={[styles.pagSizeOptText, pageSize === opt ? styles.pagSizeOptTextActive : null]}>{opt}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.pagNavRow}>
        <Pressable
          onPress={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          accessibilityLabel="Previous page"
          style={({ pressed }) => [styles.pagNav, safePage <= 1 ? styles.pagDisabled : null, pressed && styles.pressed]}
        >
          {/* Web: <span className="hidden sm:inline">Prev</span> → icon-only at phone width */}
          <ChevronLeftIcon size={12} color={cx(V4.slate300, L4.softText)} />
        </Pressable>
        <View style={styles.pagPageRow}>
          <Text style={styles.pagLabelText}>Page</Text>
          <TextInput
            style={styles.pagInput}
            value={pageInput}
            onChangeText={(t) => setPageInput(t.replace(/[^0-9]/g, ''))}
            onBlur={commitPageInput}
            onSubmitEditing={commitPageInput}
            keyboardType="number-pad"
            returnKeyType="done"
            accessibilityLabel="Jump to page"
          />
          <Text style={styles.pagLabelText}>of</Text>
          <Text style={styles.pagTotal}>{fmtNum(totalPages)}</Text>
        </View>
        <Pressable
          onPress={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          accessibilityLabel="Next page"
          style={({ pressed }) => [styles.pagNav, safePage >= totalPages ? styles.pagDisabled : null, pressed && styles.pressed]}
        >
          <ChevronRightIcon size={12} color={cx(V4.slate300, L4.softText)} />
        </Pressable>
      </View>
    </View>
  );
}

// ── Expanded section view (web ExpandedView: back, search, sort, grid, pages) ─

function ExpandedView({
  section,
  clips,
  total,
  page, // 0-based (web parity)
  loading,
  search,
  sort,
  canVote,
  onBack,
  onSearch,
  onSort,
  onPage,
  onVote,
  onInspect,
}: {
  section: ExpandableSection;
  clips: Clip[];
  total: number;
  page: number;
  loading: boolean;
  search: string;
  sort: SortOption;
  canVote: boolean;
  onBack: () => void;
  onSearch: (v: string) => void;
  onSort: (v: SortOption) => void;
  onPage: (p: number) => void;
  onVote: (c: Clip, v: VoteValue) => void;
  onInspect: (c: Clip) => void;
}) {
  const styles = useStyles(makeStyles);
  const [draft, setDraft] = useState(search);
  useEffect(() => {
    setDraft(search);
  }, [search]);

  const label = SECTION_LABEL[section];
  const isMatch = section === 'match-card';
  const isVertical = section === 'youtube-shorts' || section === 'instagram';

  return (
    <View style={{ gap: 10 }}>
      <View style={styles.expHeaderRow}>
        <GhostButton label="‹ Back" onPress={onBack} style={styles.backBtn} />
        <Text style={styles.expTitle}>{label}</Text>
        <Text style={styles.expCount}>{fmtNum(total)} clips</Text>
      </View>

      <View style={styles.expSearchRow}>
        <View style={styles.searchWrap}>
          <TextInput
            style={styles.searchInput}
            value={draft}
            onChangeText={setDraft}
            onSubmitEditing={() => onSearch(draft)}
            returnKeyType="search"
            placeholder="Search by title or player name… (press Enter)"
            placeholderTextColor="#475569"
            autoCorrect={false}
          />
          {search.length > 0 ? (
            <Pressable
              onPress={() => {
                setDraft('');
                onSearch('');
              }}
              style={styles.searchClear}
              hitSlop={8}
            >
              <Text style={styles.searchClearText}>×</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={styles.sortRow}>
          {SORT_OPTIONS.map((s) => (
            <Pressable
              key={s.id}
              onPress={() => {
                if (s.id !== sort) {
                  playSfx('click');
                  onSort(s.id);
                }
              }}
              style={({ pressed }) => [styles.sortChip, sort === s.id ? styles.sortChipActive : null, pressed && styles.pressed]}
            >
              <Text style={[styles.sortChipText, sort === s.id ? styles.sortChipTextActive : null]}>{s.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {loading ? (
        <Loading label="LOADING…" />
      ) : clips.length === 0 ? (
        <View style={styles.expEmpty}>
          <Text style={styles.expEmptyText}>No clips found{search.length > 0 ? ` for "${search}"` : ''}</Text>
        </View>
      ) : isMatch ? (
        <View style={{ gap: 12 }}>
          {clips.map((c) => (
            <MatchCardItem key={c.id} clip={c} onVote={onVote} onInspect={onInspect} canVote={canVote} />
          ))}
        </View>
      ) : isVertical ? (
        <View style={styles.vGrid}>
          {clips.map((c) => (
            <View key={c.id} style={styles.vGridCell}>
              <VideoCardVertical clip={c} onVote={onVote} onInspect={onInspect} canVote={canVote} style={{ width: '100%' }} />
            </View>
          ))}
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {clips.map((c) => (
            <VideoCardHorizontal key={c.id} clip={c} onVote={onVote} onInspect={onInspect} canVote={canVote} style={{ width: '100%' }} />
          ))}
        </View>
      )}

      {!loading ? (
        <Pagination
          page={page + 1}
          pageSize={EXPANDED_PER_PAGE}
          total={total}
          showSizes={false}
          onPageChange={(p) => onPage(p - 1)}
        />
      ) : null}
    </View>
  );
}

// ─── Panel ────────────────────────────────────────────────────────────────────

export function ClipsPanel({ onInspectPlayer }: { onInspectPlayer?: (tag: string) => void }) {
  const styles = useStyles(makeStyles);
  const { player } = useAuth();
  const isLoggedIn = player !== null;
  const canVote = isLoggedIn;

  // Feed state
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [myClipsOnly, setMyClipsOnly] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [clips, setClips] = useState<Clip[]>([]);
  const [featured, setFeatured] = useState<Clip | null>(null);
  const [liveStats, setLiveStats] = useState<LiveStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [total, setTotal] = useState(0);
  const [reloadTick, setReloadTick] = useState(0);

  // Expanded (View All) state
  const [expandedSection, setExpandedSection] = useState<ExpandableSection | null>(null);
  const [expandedClips, setExpandedClips] = useState<Clip[]>([]);
  const [expandedTotal, setExpandedTotal] = useState(0);
  const [expandedPage, setExpandedPage] = useState(0);
  const [expandedSearch, setExpandedSearch] = useState('');
  const [expandedSort, setExpandedSort] = useState<SortOption>('newest');
  const [expandedLoading, setExpandedLoading] = useState(false);

  // Submit (Share Clip) state
  const [submitOpen, setSubmitOpen] = useState(false);
  const [uploadForm, setUploadForm] = useState<UploadForm>(EMPTY_FORM);
  const [uploading, setUploading] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Vote feedback (web notify('Failed to vote.') → inline auto-clearing notice)
  const [voteNotice, setVoteNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // GET /api/clips — main feed (sort omitted → server default 'newest', web parity)
  const fetchClips = useCallback(async () => {
    setLoading(true);
    try {
      const offset = (page - 1) * pageSize;
      const qp: string[] = [`limit=${pageSize}`, `offset=${offset}`];
      if (myClipsOnly && player) {
        qp.push(`player=${encodeURIComponent(player.userTag)}`, 'pending=true');
      }
      if (filterType === 'match-card') {
        qp.push('type=match-card');
      } else if (filterType !== 'all') {
        qp.push('type=user-clip', `platform=${filterType}`);
      }
      const data = await apiJson<unknown>(`/api/clips?${qp.join('&')}`);
      const parsed = parseClipList(data);
      setClips(parsed.clips);
      setTotal(parsed.total);
      setError(null);
    } catch (e) {
      setError((e as Error).message || 'Failed to load clips');
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, myClipsOnly, player, filterType]);

  useEffect(() => {
    void fetchClips();
  }, [fetchClips, reloadTick]);

  // Reset page + close expanded view when the filter context changes (web parity)
  useEffect(() => {
    setPage(1);
    setClips([]);
    setExpandedSection(null);
    setExpandedClips([]);
  }, [filterType, myClipsOnly]);

  // Featured Top Play + live stats header
  useEffect(() => {
    let cancelled = false;
    apiJson<unknown>('/api/clips/featured')
      .then((d) => {
        if (!cancelled) setFeatured(parseClip(isObj(d) ? d.clip : null));
      })
      .catch(() => {});
    apiJson<unknown>('/api/stats/live')
      .then((d) => {
        if (!cancelled) setLiveStats(parseLiveStats(d));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  // GET /api/clips — expanded section (sort/search/pagination applied server-side)
  const fetchExpanded = useCallback(async (section: ExpandableSection, page0: number, search: string, sort: SortOption) => {
    setExpandedLoading(true);
    try {
      const qp: string[] = [`limit=${EXPANDED_PER_PAGE}`, `offset=${page0 * EXPANDED_PER_PAGE}`, `sort=${sort}`];
      if (section === 'match-card') {
        qp.push('type=match-card');
      } else {
        qp.push('type=user-clip', `platform=${section}`);
      }
      if (search.trim().length > 0) qp.push(`search=${encodeURIComponent(search.trim())}`);
      const data = await apiJson<unknown>(`/api/clips?${qp.join('&')}`);
      const parsed = parseClipList(data);
      setExpandedClips(parsed.clips);
      setExpandedTotal(parsed.total);
    } catch {
      setExpandedClips([]);
      setExpandedTotal(0);
    } finally {
      setExpandedLoading(false);
    }
  }, []);

  function handleViewAll(section: ExpandableSection) {
    haptic('tickOn');
    playSfx('click');
    setExpandedSection(section);
    setExpandedPage(0);
    setExpandedSearch('');
    setExpandedSort('newest');
    void fetchExpanded(section, 0, '', 'newest');
  }

  // POST /api/clips/vote — web optimistic toggle-undo/switch + rollback
  const optimistic = (c: Clip, v: VoteValue): Clip => {
    if (c.myVote === v) {
      return {
        ...c,
        myVote: null,
        likes: v === 'like' ? c.likes - 1 : c.likes,
        dislikes: v === 'dislike' ? c.dislikes - 1 : c.dislikes,
      };
    } else if (c.myVote) {
      const likes = v === 'like' ? c.likes + 1 : c.likes - 1;
      const dislikes = v === 'dislike' ? c.dislikes + 1 : c.dislikes - 1;
      return { ...c, myVote: v, likes, dislikes };
    }
    return {
      ...c,
      myVote: v,
      likes: v === 'like' ? c.likes + 1 : c.likes,
      dislikes: v === 'dislike' ? c.dislikes + 1 : c.dislikes,
    };
  };

  // Player-inspector (web clip-showcase.tsx handleInspectCreator parity — the
  // dossier modal refetches everything from the tag, only it is needed).
  function handleInspectCreator(clip: Clip) {
    if (!onInspectPlayer) return;
    onInspectPlayer(clip.player.userTag);
  }

  async function handleVote(clip: Clip, v: VoteValue) {
    if (!isLoggedIn) return;
    const id = clip.id;
    setVoteNotice(null);
    setClips((prev) => prev.map((c) => (c.id === id ? optimistic(c, v) : c)));
    setFeatured((f) => (f && f.id === id ? optimistic(f, v) : f));
    setExpandedClips((prev) => prev.map((c) => (c.id === id ? optimistic(c, v) : c)));
    try {
      await apiJson('/api/clips/vote', {
        method: 'POST',
        body: JSON.stringify({ clipId: id, vote: v }),
      });
      haptic('tickOn');
      playSfx('click');
    } catch {
      // rollback (all surfaces the optimistic update touched)
      setClips((prev) => prev.map((c) => (c.id === id ? clip : c)));
      setFeatured((f) => (f && f.id === id ? clip : f));
      setExpandedClips((prev) => prev.map((c) => (c.id === id ? clip : c)));
      setVoteNotice('Failed to vote.');
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      noticeTimer.current = setTimeout(() => setVoteNotice(null), 3000);
    }
  }

  // Submit flow — auto-detect platform from URL (web UploadModal parity)
  function handleUrlChange(url: string) {
    setUploadForm((f) => {
      let platform = f.platform;
      if (url.includes('/shorts/')) platform = 'YouTube Shorts';
      else if (url.includes('youtube.com') || url.includes('youtu.be')) platform = 'YouTube';
      else if (url.includes('instagram.com')) platform = 'Instagram';
      return { ...f, url, platform };
    });
  }

  async function handleUpload() {
    if (!isLoggedIn) return;
    if (uploadForm.title.trim().length === 0 || uploadForm.url.trim().length === 0) {
      setSubmitMsg({ ok: false, text: 'Title and Video URL are required.' });
      return;
    }
    setUploading(true);
    setSubmitMsg(null);
    try {
      const data = await apiJson<{ ok?: boolean; message?: string }>('/api/clips', {
        method: 'POST',
        body: JSON.stringify({
          title: uploadForm.title,
          description: uploadForm.description,
          platform: uploadForm.platform,
          url: uploadForm.url,
          chipsExtracted: parseInt(uploadForm.chips, 10) || 0,
          kills: parseInt(uploadForm.kills, 10) || 0,
          arenaName: uploadForm.arenaName,
          tags: ['Community'],
        }),
      });
      setSubmitMsg({ ok: true, text: data.message || 'Clip submitted! ⏳' });
      setUploadForm(EMPTY_FORM);
      haptic('cash');
      playSfx('cash');
      setReloadTick((t) => t + 1);
    } catch (e) {
      setSubmitMsg({ ok: false, text: (e as Error).message || 'Failed to submit clip' });
    } finally {
      setUploading(false);
    }
  }

  // Derived sections (web displayClips/ytVideos/ytShorts/igReels/matchCards)
  const isMatchCardClip = (c: Clip) => c.cardType === 'match-card';
  const featuredId = featured?.id ?? '';
  const displayClips =
    filterType !== 'all' || myClipsOnly ? clips : clips.filter((c) => c.id !== featuredId);
  const ytVideos = displayClips.filter((c) => !isMatchCardClip(c) && c.platform === 'YouTube');
  const ytShorts = displayClips.filter((c) => !isMatchCardClip(c) && c.platform === 'YouTube Shorts');
  const igReels = displayClips.filter((c) => !isMatchCardClip(c) && c.platform === 'Instagram');
  const matchCards = displayClips.filter(isMatchCardClip);
  const showViewAllTab = total > PREVIEW_LIMIT;
  const showViewAllYt = ytVideos.length >= PREVIEW_LIMIT;
  const showViewAllShorts = ytShorts.length >= PREVIEW_LIMIT;
  const showViewAllIg = igReels.length >= PREVIEW_LIMIT;
  const showViewAllMatches = matchCards.length >= PREVIEW_LIMIT;
  const isExpanded = expandedSection !== null;

  return (
    <View style={styles.panelCard}>
      {/* GlowBlob (web clip-showcase.tsx:681) — red-500/10 blob, clipped by the
          card's overflow-hidden. Light mode: bg-red-50 #FEF2F2. */}
      <View pointerEvents="none" style={styles.glowBlob} />

      {/* Onboarding banner (logged out) — flat gradient banner, web bg-gradient-to-r
          from-red-600/20 via-slate-900 to-red-600/20 border-b */}
      {!isLoggedIn ? (
        <View style={styles.onboard}>
          <LinearGradient
            colors={[
              cx('rgba(231,0,11,0.2)', 'rgba(220,38,38,0.2)'),
              cx('#0F172B', '#FFFFFF'),
              cx('rgba(231,0,11,0.2)', 'rgba(220,38,38,0.2)'),
            ] as [string, string, string]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <Text style={styles.onboardSnake}>🐍</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.onboardTitle}>Welcome to NaagMoney Highlights</Text>
            <Text style={styles.onboardBody}>
              Watch the best plays. <Text style={styles.onboardCta}>Sign in to share your own clips!</Text>
            </Text>
          </View>
        </View>
      ) : null}

      {/* Header (web clip-showcase.tsx:699-704 — h2 with Flame icon w-4 text-red-400
          + text-base font-black, p text-[11px] mt-1) */}
      <View style={styles.headerBlock}>
        <View style={{ gap: 4 }}>
          <View style={styles.headerTitleRow}>
            <FlameIcon size={16} color={cx(V4.red400, L4.redText)} />
            <Text style={styles.headerTitle}>Highlights & Esports</Text>
          </View>
          <Text style={styles.headerSub}>Top plays, clutch extractions & community highlights.</Text>
        </View>

        {/* Controls — one wrapping row (web order): ❔ How It Works / 👤 My Clips /
            platform tab group / + Share Clip — gap-1.5, wraps to row 2 with the
            tab group + Share Clip exactly like the site at phone width */}
        <View style={styles.controlsRow}>
        <Pressable
          onPress={() => {
            haptic('tickOn');
            playSfx('click');
            setShowGuide((v) => {
              const next = !v;
              if (next) {
                setMyClipsOnly(false);
                setFilterType('all');
              }
              return next;
            });
          }}
          style={({ pressed }) => [styles.ctrlBtn, showGuide ? styles.ctrlBtnActive : null, pressed && styles.pressed]}
        >
          <Text style={[styles.ctrlText, showGuide ? styles.ctrlTextActiveGuide : null]}>❔ How It Works</Text>
        </Pressable>
        {isLoggedIn ? (
          <Pressable
            onPress={() => {
              haptic('tickOn');
              playSfx('click');
              setMyClipsOnly((v) => {
                const next = !v;
                if (next) {
                  setShowGuide(false);
                  setFilterType('all');
                }
                return next;
              });
            }}
            style={({ pressed }) => [styles.ctrlBtn, myClipsOnly ? styles.ctrlBtnActiveRed : null, pressed && styles.pressed]}
          >
            <Text style={[styles.ctrlText, myClipsOnly ? styles.ctrlTextActiveRed : null]}>👤 My Clips</Text>
          </Pressable>
        ) : null}
        {/* Platform tab pill group — active bg-red-600 text-white (STN-11).
            Platform labels are `hidden xl:inline` on the web → icon-only pills
            at phone width (web parity). */}
        <View style={styles.tabRow}>
          {FILTER_TABS.map((t) => {
            const active = filterType === t.id;
            const iconColor = active ? '#FFFFFF' : cx(V4.slate500, L4.softText);
            return (
              <Pressable
                key={t.id}
                style={({ pressed }) => [styles.tabBtn, active ? styles.tabBtnActive : null, pressed && styles.pressed]}
                onPress={() => {
                  if (filterType !== t.id) {
                    setShowGuide(false);
                    setMyClipsOnly(false);
                    haptic('tickOn');
                    playSfx('click');
                    setFilterType(t.id);
                  }
                }}
              >
                {t.id === 'youtube' ? <YoutubeIcon size={12} color={iconColor} /> : null}
                {t.id === 'youtube-shorts' ? <SmartphoneIcon size={12} color={iconColor} /> : null}
                {t.id === 'instagram' ? <InstagramIcon size={12} color={iconColor} /> : null}
                {(t.id === 'all' || t.id === 'match-card') ? (
                  <Text style={[styles.tabText, active ? styles.tabTextActive : null]}>{t.label}</Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
        {isLoggedIn ? (
          <Pressable
            onPress={() => {
              haptic('tickOn');
              playSfx('click');
              setSubmitOpen(true);
            }}
            style={({ pressed }) => [styles.ctrlBtnShare, pressed && styles.pressed]}
          >
            <PlusIcon size={12} color="#FFFFFF" />
            <Text style={styles.ctrlTextShare}>Share Clip</Text>
          </Pressable>
        ) : null}
        </View>
      </View>

      {/* Live stats header (GET /api/stats/live) — All tab only + not expanded.
          Web: mx-3 mb-2.5 strip; content fits at phone width → plain row, the
          Players chip rides ml-auto exactly like the site (no scroll). */}
      {liveStats && filterType === 'all' && !isExpanded ? (
        <View style={styles.tickerOuter}>
          <View style={styles.ticker}>
            <View style={styles.todayRow}>
              <ZapIcon size={14} color={cx(V4.amber400, L4.amberText)} />
              <Text style={styles.todayLabel}>Today</Text>
            </View>
            <TickerStat icon="⚔️" value={fmtNum(liveStats.today.totalMatches)} label="Matches" />
            <TickerStat icon="✅" value={fmtNum(liveStats.today.extractions)} label="Extracts" />
            <TickerStat icon="💰" value={formatChipsIndian(liveStats.today.chipsEarned)} label="Earned" />
            <TickerStat icon="💀" value={fmtNum(liveStats.today.kills)} label="Kills" />
            {liveStats.topTodayClip ? (
              <TickerStat
                icon="🏆"
                value={`${formatChipsIndian(liveStats.topTodayClip.chipsExtracted)}c`}
                label={`Best extract (by ${liveStats.topTodayClip.player.name})`}
              />
            ) : null}
            <View style={styles.playersRow}>
              <UsersIcon size={14} color={cx(V4.info, L4.info)} />
              <Text style={styles.playersText}>
                <Text style={styles.playersCount}>{fmtNum(liveStats.totalPlayers)}</Text> Players
              </Text>
            </View>
          </View>
        </View>
      ) : null}

      {/* ═══ CONTENT AREA (web #clip-content-area px-3 pb-4) ═══ */}
      <View style={styles.contentArea}>
      {voteNotice ? <Text style={styles.errorText}>{voteNotice}</Text> : null}

      {/* Error + retry (guide stays visible even when the feed fails — web parity;
          rose-500/40 border + rose-500/10 bg + rose-600 Retry) */}
      {error && !loading ? (
        <View style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable
            onPress={() => {
              setError(null);
              setReloadTick((t) => t + 1);
            }}
            style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      {/* On-demand guide toggle (always available, even when clips exist).
          Web GuideSteps renders as a plain container — no wrapper card. */}
      {showGuide && !isExpanded ? (
        <View style={styles.guidePanel}>
          <GuideSteps isLoggedIn={isLoggedIn} onOpenUpload={() => setSubmitOpen(true)} />
        </View>
      ) : null}

      {loading && !isExpanded ? <Loading label="LOADING CLIPS…" /> : null}

      {!loading && !error && clips.length === 0 && !isExpanded && !showGuide ? (
        <UploadGuide isLoggedIn={isLoggedIn} onOpenUpload={() => setSubmitOpen(true)} />
      ) : null}
      {error && !loading && !isExpanded ? (
        <UploadGuide isLoggedIn={isLoggedIn} onOpenUpload={() => setSubmitOpen(true)} />
      ) : null}

      {/* ═══ EXPANDED VIEW (View All drill-down) ═══ */}
      {expandedSection !== null ? (
        <ExpandedView
          section={expandedSection}
          clips={expandedClips}
          total={expandedTotal}
          page={expandedPage}
          loading={expandedLoading}
          search={expandedSearch}
          sort={expandedSort}
          canVote={canVote}
          onBack={() => {
            setExpandedSection(null);
            setExpandedClips([]);
          }}
          onSearch={(v) => {
            setExpandedSearch(v);
            setExpandedPage(0);
            void fetchExpanded(expandedSection, 0, v, expandedSort);
          }}
          onSort={(v) => {
            setExpandedSort(v);
            setExpandedPage(0);
            void fetchExpanded(expandedSection, 0, expandedSearch, v);
          }}
          onPage={(p) => {
            setExpandedPage(p);
            void fetchExpanded(expandedSection, p, expandedSearch, expandedSort);
          }}
          onVote={handleVote}
          onInspect={handleInspectCreator}
        />
      ) : null}

      {/* ═══ MAIN FEED (not expanded) ═══ */}
      {!isExpanded && !error ? (
        <>
          {/* ALL tab — Featured Top Play + section rows + match-card feed */}
          {filterType === 'all' ? (
            <>
              {featured && !myClipsOnly ? (
                <View style={{ gap: 12, marginBottom: 16 }}>
                  <View style={styles.sectionHeaderRow}>
                    <View style={styles.sectionTitleRow}>
                      <TrophyIcon size={16} color={cx(V4.amber400, L4.amberText)} />
                      <Text style={styles.topPlayLabel}>Top Play</Text>
                    </View>
                  </View>
                  {isMatchCardClip(featured) ? (
                    <MatchCardItem clip={featured} canVote={canVote} showHeader={false} />
                  ) : featured.platform.toLowerCase().includes('shorts') ||
                    featured.platform.toLowerCase().includes('instagram') ? (
                    <VideoCardVertical clip={featured} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} style={{ width: '100%' }} />
                  ) : (
                    <VideoCardHorizontal clip={featured} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} style={{ width: '100%' }} />
                  )}
                  {!isLoggedIn ? (
                    /* CL5 (web clip-showcase.tsx:986-988): beat-this banner —
                        gradient row from-red-600/10 to-amber-600/10 with
                        border-red-500/20, body text slate-500. */
                    <View style={styles.beatThis}>
                      <LinearGradient
                        colors={['rgba(220,38,38,0.1)', 'rgba(217,119,6,0.1)']}
                        start={{ x: 0, y: 0.5 }}
                        end={{ x: 1, y: 0.5 }}
                        style={StyleSheet.absoluteFill}
                        pointerEvents="none"
                      />
                      <Text style={styles.beatThisText}>
                        <Text style={styles.beatThisStrong}>Can you beat this?</Text> Sign in and play to get your
                        highlight on the feed!
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}

              {ytVideos.length > 0 ? (
                <SectionRow
                  label="YouTube Videos"
                  icon={<YoutubeIcon size={12} color="#EF4444" />}
                  showViewAll={showViewAllYt}
                  onViewAll={() => handleViewAll('youtube')}
                >
                  {(showViewAllYt ? ytVideos.slice(0, PREVIEW_LIMIT) : ytVideos).map((c) => (
                    <VideoCardHorizontal key={c.id} clip={c} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} />
                  ))}
                </SectionRow>
              ) : null}

              {ytShorts.length > 0 ? (
                <SectionRow
                  label="Shorts"
                  icon={<SmartphoneIcon size={12} color="#F87171" />}
                  showViewAll={showViewAllShorts}
                  onViewAll={() => handleViewAll('youtube-shorts')}
                >
                  {(showViewAllShorts ? ytShorts.slice(0, PREVIEW_LIMIT) : ytShorts).map((c) => (
                    <VideoCardVertical key={c.id} clip={c} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} />
                  ))}
                </SectionRow>
              ) : null}

              {igReels.length > 0 ? (
                <SectionRow
                  label="Instagram Reels"
                  icon={<InstagramIcon size={12} color="#F472B6" />}
                  showViewAll={showViewAllIg}
                  onViewAll={() => handleViewAll('instagram')}
                >
                  {(showViewAllIg ? igReels.slice(0, PREVIEW_LIMIT) : igReels).map((c) => (
                    <VideoCardVertical key={c.id} clip={c} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} />
                  ))}
                </SectionRow>
              ) : null}

              {matchCards.length > 0 ? (
                <View style={{ gap: 0 }}>
                  {/* Web: flex items-center justify-between mb-2 px-1 */}
                  <View style={[styles.sectionHeaderRow, styles.matchHeaderRow]}>
                    <View style={styles.sectionTitleRow}>
                      <TrophyIcon size={16} color={cx(V4.amber400, L4.amberText)} />
                      <Text style={styles.sectionLabel}>Match Cards</Text>
                    </View>
                    {showViewAllMatches ? (
                      <Pressable onPress={() => handleViewAll('match-card')} hitSlop={6} style={({ pressed }) => [styles.viewAllBtn, pressed && styles.pressed]}>
                        <Text style={styles.viewAll}>View All</Text>
                        <ChevronRightIcon size={12} color={cx(V4.red400, L4.redText)} />
                      </Pressable>
                    ) : null}
                  </View>
                  {/* Web: space-y-3 = 12px between feed cards */}
                  <View style={{ gap: 12 }}>
                    {matchCards.slice(0, PREVIEW_LIMIT).map((c) => (
                      <MatchCardItem key={c.id} clip={c} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} />
                    ))}
                  </View>
                </View>
              ) : null}
            </>
          ) : null}

          {/* Platform tabs — single section row each (type=user-clip + platform=…) */}
          {filterType === 'youtube' ? (
            ytVideos.length > 0 ? (
              <SectionRow
                label="YouTube Videos"
                icon={<YoutubeIcon size={12} color="#EF4444" />}
                showViewAll={showViewAllTab}
                onViewAll={() => handleViewAll('youtube')}
              >
                {(showViewAllTab ? ytVideos.slice(0, PREVIEW_LIMIT) : ytVideos).map((c) => (
                  <VideoCardHorizontal key={c.id} clip={c} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} />
                ))}
              </SectionRow>
            ) : (
              <PlatformEmpty label="YouTube Videos" />
            )
          ) : null}
          {filterType === 'youtube-shorts' ? (
            ytShorts.length > 0 ? (
              <SectionRow
                label="YouTube Shorts"
                icon={<SmartphoneIcon size={12} color="#F87171" />}
                showViewAll={showViewAllTab}
                onViewAll={() => handleViewAll('youtube-shorts')}
              >
                {(showViewAllTab ? ytShorts.slice(0, PREVIEW_LIMIT) : ytShorts).map((c) => (
                  <VideoCardVertical key={c.id} clip={c} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} />
                ))}
              </SectionRow>
            ) : (
              <PlatformEmpty label="YouTube Shorts" />
            )
          ) : null}
          {filterType === 'instagram' ? (
            igReels.length > 0 ? (
              <SectionRow
                label="Instagram Reels"
                icon={<InstagramIcon size={12} color="#F472B6" />}
                showViewAll={showViewAllTab}
                onViewAll={() => handleViewAll('instagram')}
              >
                {(showViewAllTab ? igReels.slice(0, PREVIEW_LIMIT) : igReels).map((c) => (
                  <VideoCardVertical key={c.id} clip={c} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} />
                ))}
              </SectionRow>
            ) : (
              <PlatformEmpty label="Instagram Reels" />
            )
          ) : null}

          {/* Matches tab — type=match-card feed */}
          {filterType === 'match-card' ? (
            matchCards.length > 0 ? (
              <View style={{ gap: 10 }}>
                <View style={styles.sectionHeaderRow}>
                  <View style={styles.sectionTitleRow}>
                    <TrophyIcon size={12} color="#FBBF24" />
                    <Text style={styles.sectionLabel}>Match Cards</Text>
                  </View>
                </View>
                {(showViewAllTab ? matchCards.slice(0, PREVIEW_LIMIT) : matchCards).map((c) => (
                  <MatchCardItem key={c.id} clip={c} onVote={handleVote} onInspect={handleInspectCreator} canVote={canVote} />
                ))}
                {showViewAllTab && matchCards.length > PREVIEW_LIMIT ? (
                  <Pressable
                    onPress={() => handleViewAll('match-card')}
                    style={({ pressed }) => [styles.viewAllBig, pressed && styles.pressed]}
                  >
                    <Grid3X3Icon size={14} color={cx(V4.slate300, L4.softText)} />
                    <Text style={styles.viewAllBigText}>View All {fmtNum(total)} Match Cards</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <PlatformEmpty label="Match Cards" />
            )
          ) : null}

          {/* Main pagination — Gmail-style (web parity: page size 25/50/100/250) */}
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            showSizes
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </>
      ) : null}
      </View>

      {/* ═══ SUBMIT CLIP — overlay modal (web UploadModal: fixed inset-0, centered
          max-w-md card, sticky header + X, footer Cancel + Submit for Review) ═══ */}
      {isLoggedIn ? (
        <Modal
          transparent
          visible={submitOpen}
          animationType="fade"
          onRequestClose={() => setSubmitOpen(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              {/* Sticky header (web sticky top-0 bg-slate-900 border-b) */}
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Share Your Clip</Text>
                <Pressable
                  onPress={() => {
                    haptic('tickOn');
                    setSubmitOpen(false);
                  }}
                  accessibilityLabel="Close"
                  hitSlop={8}
                  style={({ pressed }) => [styles.modalClose, pressed && styles.pressed]}
                >
                  <XIcon size={24} color="#94A3B8" />
                </Pressable>
              </View>
              <ScrollView
                style={styles.modalBody}
                contentContainerStyle={styles.modalBodyContent}
                keyboardShouldPersistTaps="handled"
              >
                <View style={styles.howToBox}>
                  <Text style={styles.howToTitle}>How to share your clip:</Text>
                  <Text style={styles.howToLine}>1. Record your NaagMoney gameplay (phone screen record, OBS, etc.)</Text>
                  <Text style={styles.howToLine}>
                    2. Upload to <Text style={styles.howToStrong}>YouTube</Text>,{' '}
                    <Text style={styles.howToStrong}>YouTube Shorts</Text>, or{' '}
                    <Text style={styles.howToPink}>Instagram Reels</Text>
                  </Text>
                  <Text style={styles.howToLine}>3. Paste the video link below with a descriptive title</Text>
                  <Text style={styles.howToLine}>
                    4. Your clip appears after <Text style={styles.howToAmber}>admin review</Text>
                  </Text>
                </View>

                {/* Guidelines card (web upload-modal.tsx "What to share / Do NOT share") */}
                <View style={styles.guidelinesCard}>
                  <Text style={styles.guidelinesShareTitle}>✅ What to share:</Text>
                  <Text style={styles.guidelinesLine}>• NaagMoney gameplay — extractions, clutch plays, multi-kills</Text>
                  <Text style={styles.guidelinesLine}>• Arena strategies, snake builds, tournament highlights</Text>
                  <Text style={styles.guidelinesLine}>
                    <Text style={styles.guidelinesDim}>Good examples: </Text>
                    <Text style={styles.guidelinesExample}>
                      "INSANE 1v2 Extraction in Neon Grid!" / "5-Kill Streak Scrap Alley Run"
                    </Text>
                  </Text>
                  <Text style={styles.guidelinesNoTitle}>🚫 Do NOT share:</Text>
                  <Text style={styles.guidelinesLine}>• Obscene, abusive, or discriminatory content</Text>
                  <Text style={styles.guidelinesLine}>• Non-gameplay content (unrelated videos, spam)</Text>
                  <Text style={styles.guidelinesLine}>• Clickbait titles that don't match the clip</Text>
                  <Text style={styles.guidelinesLine}>• Personal information of other players</Text>
                </View>

                <View>
                  <MicroLabel>Clip Title (5-120 chars)</MicroLabel>
                  <TextInput
                    style={styles.input}
                    value={uploadForm.title}
                    onChangeText={(t) => setUploadForm((f) => ({ ...f, title: t }))}
                    maxLength={120}
                    placeholder={'e.g. "INSANE 1V2 EXTRACTION CLUTCH!"'}
                    placeholderTextColor="#475569"
                  />
                  <Text style={[styles.charCount, uploadForm.title.length < 5 ? styles.charCountLow : null]}>
                    {uploadForm.title.length}/120
                  </Text>
                </View>

                <View>
                  <MicroLabel>Description (optional, max 300)</MicroLabel>
                  <TextInput
                    style={styles.input}
                    value={uploadForm.description}
                    onChangeText={(t) => setUploadForm((f) => ({ ...f, description: t }))}
                    maxLength={300}
                    multiline
                    placeholder="e.g. Down to 10 HP, grabbed extraction with 2 snakes chasing..."
                    placeholderTextColor="#475569"
                  />
                </View>

                <View>
                  <MicroLabel>Platform</MicroLabel>
                  <View style={styles.chipRow}>
                    {SUBMIT_PLATFORMS.map((p) => {
                      const active = uploadForm.platform === p.id;
                      return (
                        <Pressable
                          key={p.id}
                          style={({ pressed }) => [styles.platformChip, active ? styles.platformChipActive : null, pressed && styles.pressed]}
                          onPress={() => {
                            haptic('tickOn');
                            setUploadForm((f) => ({ ...f, platform: p.id }));
                          }}
                        >
                          <Text style={[styles.platformText, active ? styles.platformTextActive : null]}>{p.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <MicroLabel>Chips Extracted</MicroLabel>
                    <TextInput
                      style={styles.input}
                      value={uploadForm.chips}
                      onChangeText={(t) => setUploadForm((f) => ({ ...f, chips: t }))}
                      keyboardType="numeric"
                      placeholder="e.g. 2500000"
                      placeholderTextColor="#475569"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <MicroLabel>Kills</MicroLabel>
                    <TextInput
                      style={styles.input}
                      value={uploadForm.kills}
                      onChangeText={(t) => setUploadForm((f) => ({ ...f, kills: t }))}
                      keyboardType="numeric"
                      placeholder="e.g. 5"
                      placeholderTextColor="#475569"
                    />
                  </View>
                </View>

                <View>
                  <MicroLabel>Arena Name</MicroLabel>
                  <TextInput
                    style={styles.input}
                    value={uploadForm.arenaName}
                    onChangeText={(t) => setUploadForm((f) => ({ ...f, arenaName: t }))}
                    placeholder="e.g. Scrap Alley"
                    placeholderTextColor="#475569"
                  />
                </View>

                <View>
                  <MicroLabel>Video URL * (auto-detects platform)</MicroLabel>
                  <TextInput
                    style={styles.input}
                    value={uploadForm.url}
                    onChangeText={handleUrlChange}
                    keyboardType="url"
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="https://youtube.com/watch?v=... or https://instagram.com/reel/..."
                    placeholderTextColor="#475569"
                  />
                </View>

                <View style={styles.reviewNotice}>
                  {/* CL7 (web upload-modal.tsx:114-116): Clock icon amber-400
                      before the review-notice text. */}
                  <ClockIcon size={14} color={theme.amber400} />
                  <Text style={styles.reviewNoticeText}>
                    All clips are reviewed before appearing publicly. Prohibited content will be rejected.
                  </Text>
                </View>

                {submitMsg ? (
                  <Text style={submitMsg.ok ? styles.okText : styles.errorText}>{submitMsg.text}</Text>
                ) : null}
              </ScrollView>
              {/* Footer (web actions row: Cancel + Submit for Review) */}
              <View style={styles.modalFooter}>
                <Pressable
                  onPress={() => {
                    haptic('tickOn');
                    setSubmitOpen(false);
                  }}
                  disabled={uploading}
                  style={({ pressed }) => [styles.modalCancelBtn, uploading && styles.modalBtnDisabled, pressed && styles.pressed]}
                >
                  <Text style={styles.modalCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  onPress={() => void handleUpload()}
                  disabled={uploading}
                  style={({ pressed }) => [styles.modalSubmitBtn, uploading && styles.modalBtnDisabled, pressed && styles.pressed]}
                >
                  {uploading ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
                  <Text style={styles.modalSubmitText}>Submit for Review</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}

// ─── Styles (dark-gold mapping: red/pink→danger, amber→goldBright, emerald→success) ──

function makeStyles() {
  return StyleSheet.create({
  // Panel card (web clip-showcase.tsx:680 — relative rounded-2xl border
  // border-slate-800/80 bg-slate-900/60 shadow-md overflow-hidden, p-0)
  panelCard: {
    backgroundColor: cx('rgba(15,23,43,0.6)', L4.cardBg),
    borderRadius: 16,
    borderWidth: 1,
    borderColor: cx('rgba(29,41,61,0.8)', L4.cardBorder),
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  // GlowBlob (web _panel-primitives — w-56 h-56 rounded-full bg-red-500/10,
  // -top-12 -right-12; light: bg-red-50 #FEF2F2)
  glowBlob: {
    position: 'absolute',
    top: -48,
    right: -48,
    width: 224,
    height: 224,
    borderRadius: 112,
    backgroundColor: cx('rgba(250,38,58,0.1)', L4.chipBg),
  },
  // Header (web px-3 pt-3 pb-2.5 flex flex-col gap-2)
  headerBlock: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, gap: 8 },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerTitle: {
    color: cx('#FFFFFF', L4.body),
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '900',
    letterSpacing: -0.4,
    fontFamily: sansFamily('900'),
  },
  headerSub: {
    color: cx(V4.slate400, L4.body),
    fontSize: 11,
    lineHeight: 16.5,
    // web mt-1 = 4px — provided by the parent gap-4 (no extra marginTop)
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
  },
  pressed: { opacity: 0.85 },
  errorText: { color: theme.danger, fontSize: 12 },
  okText: { color: theme.success, fontSize: 12 },
  errorBox: {
    gap: 8,
    backgroundColor: 'rgba(244,63,94,0.1)', // web rose-500/10
    borderWidth: 1,
    borderColor: 'rgba(244,63,94,0.4)', // web rose-500/40
    borderRadius: theme.radius,
    padding: 14,
  },
  retryBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#E11D48', // web rose-600
    borderRadius: 10,
    minHeight: 36,
    paddingVertical: 8,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  retryBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },

  // Onboarding banner — flat gradient strip (web px-3 py-2.5 gap-2 border-b
  // border-red-500/20; 🐍 text-lg leading-6, h3 text-xs font-bold, p text-[11px] mt-0.5)
  onboard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: cx('rgba(250,38,58,0.2)', L4.chipBorder),
    paddingVertical: 10,
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  onboardSnake: { fontSize: 18, lineHeight: 24 },
  onboardTitle: { color: cx('#FFFFFF', L4.body), fontWeight: '700', fontSize: 12, lineHeight: 16 },
  onboardBody: {
    color: cx(V4.slate400, L4.body),
    fontSize: 11,
    lineHeight: 16.5,
    marginTop: 2,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
  },
  onboardCta: { color: cx(V4.red400, L4.redText), fontWeight: '700' },

  // Controls (web gap-1.5; pills px-2.5 py-1.5 rounded-xl border font-bold
  // text-[11px] uppercase tracking-wider — bg-slate-950 border-slate-800
  // text-slate-300 idle; light pill bg = #F8FAFC, probed)
  controlsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  ctrlBtn: {
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    backgroundColor: cx(V4.slate950, L4.pillBg),
    borderRadius: 14,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  ctrlBtnActive: { backgroundColor: cx('rgba(255,185,0,0.2)', '#FEF3C7'), borderColor: cx('rgba(255,185,0,0.4)', L4.cardBorder) },
  ctrlBtnActiveRed: { backgroundColor: cx(V4.red600, L4.red600), borderColor: cx(V4.red600, L4.red600) },
  ctrlText: {
    color: cx(V4.slate300, L4.softText),
    fontWeight: '700',
    fontSize: 11,
    lineHeight: 16.5,
    letterSpacing: 0.55,
    textTransform: 'uppercase',
  },
  ctrlTextActiveRed: { color: '#FFFFFF' }, // web My Clips active text-white
  ctrlTextActiveGuide: { color: cx(V4.amber300, L4.amberText) }, // web How It Works active text-amber-300
  ctrlBtnShare: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: cx(V4.red600, L4.red600), // web red-600 (#E7000B v4 / #DC2626 light)
    borderRadius: 14,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  ctrlTextShare: { color: '#FFFFFF', fontWeight: '700', fontSize: 11, lineHeight: 16.5, letterSpacing: 0.55, textTransform: 'uppercase' },

  // Filter tabs — web: flex items-center gap-0.5 bg-slate-950 rounded-xl border
  // border-slate-800 p-0.5 (pill = 14px v4 radius); buttons px-2 py-1 rounded-lg
  // (10px) text-[10px] font-bold uppercase tracking-wider; active bg-red-600.
  tabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: cx(V4.slate950, L4.warmBg),
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    borderRadius: 14,
    padding: 2,
    gap: 2,
  },
  tabBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 10 },
  tabBtnActive: { backgroundColor: cx(V4.red600, L4.red600) },
  tabText: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 10,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  tabTextActive: { color: '#FFFFFF' },

  // Live stats ticker — web mx-3 mb-2.5 strip: rounded-xl bg-slate-950/80
  // border-slate-800/60 py-1.5 px-2.5 gap-2.5; Zap/Users w-3.5 (14);
  // StatChip = emoji text-base + value text-[11px] font-mono font-bold
  // text-slate-300 (label hidden sm:inline); Players chip ml-auto.
  tickerOuter: { marginHorizontal: 12, marginBottom: 10 },
  ticker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: cx('rgba(29,41,61,0.6)', L4.cardBorder),
    backgroundColor: cx('rgba(2,6,24,0.8)', L4.warmBg),
    paddingHorizontal: 10,
    paddingVertical: 6,
    overflow: 'hidden',
  },
  todayRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  todayLabel: {
    color: cx(V4.slate400, L4.body),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
    fontFamily: monoFamily(cx('400', '700')),
  },
  tickerStat: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tickerIcon: { fontSize: 12, lineHeight: 16 },
  tickerValue: {
    color: cx(V4.slate300, L4.body),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('700', '800') as TextStyle['fontWeight'],
    fontVariant: ['tabular-nums'],
    fontFamily: monoFamily(cx('700', '800')),
  },
  playersRow: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6 },
  playersText: { color: cx(V4.slate500, L4.softText), fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily(cx('400', '700')) },
  playersCount: { color: cx(V4.info, L4.info), fontWeight: '700', fontFamily: monoFamily('700') },

  // Section rows — web ScrollRow header: text-xs font-mono font-bold uppercase
  // tracking-widest (1.2px); Top Play = text-amber-300 (#FFD230 v4);
  // View All = text-[11px] font-bold text-red-400 uppercase tracking-wider.
  sectionRow: { gap: 8 },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // Match Cards header (web mb-2 px-1); Top Play header rides the parent gap-12
  matchHeaderRow: { paddingHorizontal: 4, marginBottom: 8 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionLabel: {
    color: cx(V4.slate300, L4.softText),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  topPlayLabel: {
    color: cx(V4.amber300, L4.amberText),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  viewAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  viewAll: {
    color: cx(V4.red400, L4.redText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('700', '800') as TextStyle['fontWeight'],
    letterSpacing: 0.55,
    textTransform: 'uppercase',
  },
  hScroll: { flexDirection: 'row', gap: 12, paddingRight: 6, alignItems: 'stretch' },
  // Trailing dashed "View All" tile (web w-40 min-h-[120px] border-dashed
  // border-slate-700 rounded-xl — 14px v4 radius, #314158 v4 slate-700)
  viewAllTile: {
    width: 160,
    minHeight: 120,
    alignSelf: 'stretch',
    borderWidth: 1.5,
    borderColor: cx(V4.slate700, L4.cardBorder),
    borderStyle: 'dashed',
    borderRadius: 14,
    backgroundColor: cx('rgba(2,6,24,0.4)', L4.warmBg),
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  viewAllTileText: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.55,
    textTransform: 'uppercase',
  },
  // Web matches-tab "View All N Match Cards" button: mx-auto mt-2 flex
  // items-center gap-1 rounded-lg border border-slate-800 bg-slate-950/80
  // px-2.5 py-1.5 text-[11px] font-bold text-slate-300
  viewAllBig: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    backgroundColor: cx('rgba(2,6,24,0.8)', L4.warmBg),
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  viewAllBigText: {
    color: cx(V4.slate300, L4.softText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('700', '800') as TextStyle['fontWeight'],
  },

  // Cards — web VideoCardHorizontal: w-[440px] rounded-xl border border-slate-800
  // bg-slate-950/70 shadow-md overflow-hidden; thumb w-56 h-[160px]; info p-2.5.
  card: {
    width: 440,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    backgroundColor: cx('rgba(2,6,24,0.7)', L4.warmBg),
    overflow: 'hidden',
  },
  hCardRow: { flexDirection: 'row', gap: 0 },
  thumb: { width: 224, height: 160, borderRadius: 0, overflow: 'hidden', backgroundColor: theme.cardAlt },
  // VideoCardVertical thumbnail: aspect-[9/16] portrait (web parity fix 15)
  thumbTall: { width: '100%', aspectRatio: 9 / 16, borderRadius: 0 },
  thumbFallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  thumbGlyph: { fontSize: 22, color: theme.mutedForeground },
  // Thumb chip — web text-[9px] font-mono font-bold text-emerald-300 bg-emerald-500/20
  // border-emerald-500/40 rounded
  thumbChip: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: `${theme.success}33`,
    borderWidth: 1,
    borderColor: `${theme.success}66`,
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  thumbChipText: { color: theme.emerald300, fontSize: 9, fontWeight: '700', fontFamily: monoFamily('700') },
  // Web info column: flex-1 min-w-0 p-2.5 flex flex-col justify-center
  hCardInfo: { flex: 1, minWidth: 0, padding: 10, gap: 4, justifyContent: 'center' },
  // Web: title text-sm font-bold leading-tight; meta text-[11px] font-mono
  // (player slate-500, time slate-600 — NOT mono)
  cardTitle: { color: cx('#FFFFFF', L4.body), fontWeight: '700', fontSize: 14, lineHeight: 17.5 },
  cardDesc: { color: cx(V4.slate400, L4.body), fontSize: 11, lineHeight: 15 },
  cardMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap', marginTop: 4 },
  cardPlayer: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
    fontFamily: monoFamily(cx('400', '700')),
  },
  cardTime: {
    color: cx(V4.slate600, L4.softText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
  },
  cardVoteDivider: { borderTopWidth: 1, borderTopColor: cx('rgba(29,41,61,0.6)', L4.cardBorder) },
  // Video card footer row (web px-2.5 py-1.5 gap-2; Profile ml-auto)
  cardFooterRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 10 },
  profileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 'auto',
    borderRadius: 8,
    paddingVertical: 0,
    paddingHorizontal: 0,
  },
  profileBtnText: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
  },
  // Feed (match card) Profile = text-xs (12px, web clip-showcase.tsx:963)
  feedProfileText: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 12,
    lineHeight: 16,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
  },

  // VideoCardVertical w-52 = 208px (web parity fix 15)
  vCard: {
    width: 208,
    padding: 10,
    gap: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    backgroundColor: cx('rgba(2,6,24,0.7)', L4.warmBg),
    overflow: 'hidden',
  },
  // CL8 (web clip-showcase.tsx:1069): vertical card title = font-bold (700)
  vCardTitle: { color: cx('#FFFFFF', L4.body), fontWeight: '700', fontSize: 12, lineHeight: 16 },
  vCardDesc: { color: cx(V4.slate400, L4.body), fontSize: 10, lineHeight: 15 },
  vCardMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },

  // Vote row — feed text-xs font-bold (icons w-3.5 = 14); counts slate-500 idle
  voteRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // Content area (web #clip-content-area px-3 pb-4 — everything below the
  // ticker lives here; sections carry their own bottom margins)
  contentArea: { paddingHorizontal: 12, paddingBottom: 16 },

  // Pressables are bare (web buttons have no vertical padding — row height 16)
  voteBtn: { paddingVertical: 0, paddingHorizontal: 0 },
  voteBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  voteText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: cx('700', '800') as TextStyle['fontWeight'],
    fontVariant: ['tabular-nums'],
    fontFamily: monoFamily(cx('700', '800')),
  },
  voteDisabled: { opacity: 0.4 },

  // Feed header (match cards) — web: px-1 gap-2.5 mb-2; flag text-lg leading-none
  feedHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4, marginBottom: 8 },
  feedInspectBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, maxWidth: '100%' },
  feedIdentity: { flexShrink: 1 },
  feedFlag: { fontSize: 18, lineHeight: 18 },
  // In-card flag = text-xl leading-none (20px)
  feedFlagLg: { fontSize: 20, lineHeight: 20 },
  feedNameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  feedName: { color: cx('#FFFFFF', L4.body), fontWeight: '700', fontSize: 12, lineHeight: 16 },
  feedClan: {
    color: cx(V4.red400, L4.redText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('400', '800') as TextStyle['fontWeight'],
    fontFamily: monoFamily(cx('400', '800')),
  },
  // CL3 (web clip-showcase.tsx:942): boxed clan chip — bg-red-500/10
  // border-red-500/20 px-1 py-0.5 rounded (4px corners, not a pill).
  feedClanChip: {
    backgroundColor: cx('rgba(250,38,58,0.1)', L4.chipBg),
    borderWidth: 1,
    borderColor: cx('rgba(250,38,58,0.2)', L4.chipBorder),
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  // In-card clan chip = px-1.5 (6px horizontal, web match-card-visual.tsx:88)
  feedClanChipLg: {
    backgroundColor: cx('rgba(250,38,58,0.1)', L4.chipBg),
    borderWidth: 1,
    borderColor: cx('rgba(250,38,58,0.2)', L4.chipBorder),
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  feedSub: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
    fontFamily: monoFamily(cx('400', '700')),
  },
  // Web feed tags: ml-auto flex items-center gap-1.5... measured gap 6
  feedTags: { flexDirection: 'row', gap: 6, marginLeft: 'auto', alignItems: 'center' },
  // web: bg-red-500/10 border-red-500/20 rounded-full, text-[11px] font-mono
  // text-red-300 (#FFA2A2 v4) px-1.5 py-0.5 — measured pad 2/6
  tagChip: {
    backgroundColor: cx('rgba(250,38,58,0.1)', L4.chipBg),
    borderWidth: 1,
    borderColor: cx('rgba(250,38,58,0.2)', L4.chipBorder),
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  tagChipText: {
    color: cx(V4.red300, L4.redText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('400', '800') as TextStyle['fontWeight'],
    fontFamily: monoFamily(cx('400', '800')),
  },
  // Web: border-b border-slate-800/40 mt-3
  feedDivider: { borderTopWidth: 1, borderTopColor: cx('rgba(29,41,61,0.4)', L4.cardBorder), marginTop: 12 },
  // Web FeedItem vote row: px-1 gap-3 mt-2.5 — ALL left-aligned
  feedVoteRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4, marginTop: 10 },

  // Match card body (web match-card-visual.tsx compact: p-2.5, arena mb-2,
  // player mb-2.5 gap-2, stats grid gap-1.5, footer mt-2.5 pt-2 border-t)
  matchCard: { padding: 0, overflow: 'hidden', gap: 0 },
  matchStrip: { height: 6, width: '100%' },
  matchBody: { padding: 10 },
  matchArenaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  matchArena: {
    flexShrink: 1,
    color: cx(V4.slate500, L4.softText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    letterSpacing: 0.55,
    textTransform: 'uppercase',
    fontFamily: monoFamily('700'),
  },
  outcomeBadge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 },
  outcomeText: {
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('700', '800') as TextStyle['fontWeight'],
    fontFamily: monoFamily(cx('700', '800')),
    letterSpacing: 0.55,
    textTransform: 'uppercase',
  },
  matchPlayerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  statGrid: { flexDirection: 'row', gap: 6 },
  // Web StatPill (match-card-visual.tsx:213-220): py-1.5 rounded-xl
  // bg-slate-900/80 border-slate-800/50, block flow — icon (text-xs lh16 +
  // mb-0.5), value (text-xs lh16), label (text-[10px] lh15 tracking-wider)
  statPill: {
    flex: 1,
    backgroundColor: cx('rgba(15,23,43,0.8)', '#FFFFFF'),
    borderWidth: 1,
    borderColor: cx('rgba(29,41,61,0.5)', L4.cardBorder),
    borderRadius: 14,
    alignItems: 'center',
    paddingVertical: 6,
  },
  statPillIcon: { fontSize: 12, lineHeight: 16, marginBottom: 2 },
  statPillValue: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: cx('700', '800') as TextStyle['fontWeight'],
    fontVariant: ['tabular-nums'],
    fontFamily: monoFamily(cx('700', '800')),
  },
  statPillLabel: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 10,
    lineHeight: 15,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  matchFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: cx('rgba(29,41,61,0.6)', L4.cardBorder),
    marginTop: 10,
    paddingTop: 8,
  },
  matchBrand: {
    color: cx(V4.slate600, '#334155'),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: cx('400', '600') as TextStyle['fontWeight'],
    fontFamily: monoFamily(cx('400', '600')),
  },
  matchUpvotesRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  matchUpvotesFire: { fontSize: 11, lineHeight: 16.5, color: cx(V4.slate500, L4.softText) },
  matchUpvotes: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 11,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },

  // Status tag — web text-[9px] font-mono font-bold uppercase tracking-wider;
  // pending amber-300 bg-amber-500/10 border-amber-500/30; rejected red-300
  // bg-red-500/10 border-red-500/30
  statusTag: { borderWidth: 1, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 2 },
  statusPending: { borderColor: cx('rgba(255,185,0,0.3)', L4.cardBorder), backgroundColor: cx('rgba(255,185,0,0.1)', '#FEF3C7') },
  statusRejected: { borderColor: cx('rgba(250,38,58,0.3)', L4.chipBorder), backgroundColor: cx('rgba(250,38,58,0.1)', L4.chipBg) },
  statusTagText: { fontSize: 9, lineHeight: 13.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, fontFamily: monoFamily('700') },

  // Platform empty — CL9: lucide Film text-slate-700, 11px slate-500 caption
  platformEmpty: { alignItems: 'center', padding: 24, gap: 6 },
  platformEmptyText: { color: theme.slate500, fontSize: 11 },

  // Expanded view (web: back pill px-2 py-1 rounded-lg bg-slate-950 border
  // border-slate-800 text-[11px] font-bold; title text-xs font-bold; count
  // text-[11px] font-mono text-slate-500; search py-1.5 px-7 rounded-lg
  // bg-slate-950 border border-slate-800 text-[11px])
  expHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  backBtn: { paddingVertical: 4, paddingHorizontal: 8, borderRadius: 10 },
  expTitle: { color: cx('#FFFFFF', L4.body), fontWeight: '700', fontSize: 12, lineHeight: 16 },
  expCount: { color: cx(V4.slate500, L4.softText), fontSize: 11, lineHeight: 16.5, fontFamily: monoFamily(cx('400', '700')) },
  expSearchRow: { gap: 8 },
  searchWrap: { position: 'relative' },
  searchInput: {
    backgroundColor: cx(V4.slate950, L4.pillBg),
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    borderRadius: 10,
    paddingHorizontal: 28,
    paddingVertical: 6,
    color: cx('#FFFFFF', L4.body),
    fontSize: 11,
  },
  searchClear: { position: 'absolute', right: 8, top: 0, bottom: 0, justifyContent: 'center' },
  searchClearText: { color: cx(V4.slate600, L4.softText), fontSize: 16 },
  sortRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  sortChip: {
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    backgroundColor: cx(V4.slate950, L4.pillBg),
    borderRadius: 10,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  sortChipActive: { backgroundColor: cx(V4.red600, L4.red600), borderColor: cx(V4.red600, L4.red600) },
  sortChipText: { color: cx(V4.slate500, L4.softText), fontSize: 10, fontWeight: '700' },
  sortChipTextActive: { color: '#FFFFFF' },
  expEmpty: { alignItems: 'center', padding: 24 },
  expEmptyText: { color: cx(V4.slate500, L4.softText), fontSize: 12 },
  vGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  vGridCell: { width: '48.5%' },

  // Guide — StepCards stack 1-col on mobile (web grid grid-cols-1 sm:grid-cols-3)
  guide: { alignItems: 'center', gap: 10 },
  // CL4 (web clip-showcase.tsx:374-378): 48px rounded-2xl tile with the
  // red→amber diagonal gradient underlay + red-500/20 border.
  guideTile: {
    width: 48,
    height: 48,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(239,68,68,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  // Web GuideSteps root = plain container (no wrapper card) with space-y
  guidePanel: { gap: 12 },
  guideTitle: { color: cx('#FFFFFF', L4.body), fontSize: 11, lineHeight: 16.5, fontWeight: '900' },
  guideBody: { color: cx(V4.slate400, L4.body), fontSize: 11, textAlign: 'center', lineHeight: 16.5 },
  stepRow: { flexDirection: 'column', gap: 8, alignSelf: 'stretch' },
  // Web StepCard: rounded-xl bg-slate-950/80 border border-slate-800 p-2
  // text-center (14px v4 radius)
  stepCard: {
    alignSelf: 'stretch',
    backgroundColor: cx('rgba(2,6,24,0.8)', L4.warmBg),
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    borderRadius: 14,
    padding: 8,
    alignItems: 'center',
    gap: 2,
  },
  stepNum: {
    color: cx(V4.red400, L4.redText),
    fontSize: 10,
    lineHeight: 16.5,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
    textTransform: 'uppercase',
  },
  stepTitle: { color: cx('#FFFFFF', L4.body), fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  stepDesc: { color: cx(V4.slate500, L4.softText), fontSize: 10, lineHeight: 12.5, textAlign: 'center' },
  // Web info box: rounded-xl bg-slate-950/80 border border-slate-800 p-2.5
  guideBox: {
    alignSelf: 'stretch',
    backgroundColor: cx('rgba(2,6,24,0.8)', L4.warmBg),
    borderWidth: 1,
    borderColor: cx(V4.slate800, L4.cardBorder),
    borderRadius: 14,
    padding: 10,
    gap: 6,
  },
  guideBoxTitle: { color: cx(V4.slate300, L4.softText), fontSize: 11, lineHeight: 16.5, fontWeight: '700' },
  guideLine: { color: cx(V4.slate400, L4.body), fontSize: 11, lineHeight: 16.5 },
  guideCheck: { color: cx(V4.emerald400, L4.emeraldText) }, // web ✓ text-emerald-400
  guideLead: { color: cx(V4.slate300, L4.softText), fontWeight: '700' },
  guideSignIn: { color: cx(V4.slate500, L4.softText), fontSize: 11, lineHeight: 16.5, fontStyle: 'italic', textAlign: 'center' },
  // "Share Your First Clip" CTA — web px-2.5 py-1.5 rounded-xl bg-red-600
  shareFirstBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    alignSelf: 'center',
    backgroundColor: cx(V4.red600, L4.red600),
    borderRadius: 14,
    paddingVertical: 6,
    paddingHorizontal: 10,
  },
  shareFirstText: { color: '#FFFFFF', fontSize: 11, lineHeight: 16.5, fontWeight: '700', letterSpacing: 0.55, textTransform: 'uppercase' },

  // CL5 (web clip-showcase.tsx:986-988): "Can you beat this?" banner —
  // mt-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-red-600/10 to-amber-600/10
  // border-red-500/20; p text-xs (12) — strong = text-white font-bold,
  // rest = text-slate-500.
  beatThis: {
    borderWidth: 1,
    borderColor: cx('rgba(250,38,58,0.2)', L4.chipBorder),
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
    overflow: 'hidden',
  },
  beatThisText: { color: cx(V4.slate500, L4.softText), fontSize: 12, lineHeight: 18, textAlign: 'center' },
  beatThisStrong: { color: cx('#FFFFFF', L4.body), fontWeight: '700' },

  // Pagination (web ui/pagination.tsx: flex-wrap justify-between px-4 py-2.5
  // border-t border-slate-800/60 bg-slate-950/40 gap-3; text-[10px] font-mono
  // text-slate-400; labels font-bold uppercase tracking-wider text-slate-500;
  // nav buttons px-2.5 py-1 rounded-lg border border-slate-700 text-[10px]
  // font-bold text-slate-300 — Prev/Next labels hidden sm:inline)
  pagWrap: {
    borderTopWidth: 1,
    borderTopColor: cx('rgba(29,41,61,0.6)', L4.cardBorder),
    backgroundColor: cx('rgba(2,6,24,0.4)', L4.warmBg),
    paddingVertical: 10,
    paddingHorizontal: 16,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  pagLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pagRange: {
    color: cx(V4.slate400, L4.body),
    fontSize: 10,
    lineHeight: 15,
    fontWeight: cx('400', '700') as TextStyle['fontWeight'],
    fontFamily: monoFamily(cx('400', '700')),
  },
  pagSep: { color: cx(V4.slate700, L4.cardBorder), fontSize: 10, lineHeight: 15, fontWeight: cx('400', '700') as TextStyle['fontWeight'] },
  pagSizeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pagLabelText: {
    color: cx(V4.slate500, L4.softText),
    fontSize: 10,
    lineHeight: 15,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    fontFamily: monoFamily('700'),
  },
  // <select> equivalent: bg-slate-900 border border-slate-700 rounded px-1.5
  // py-0.5 text-[10px] text-white (53×21 measured)
  pagSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: cx(V4.slate900, '#FFFFFF'),
    borderWidth: 1,
    borderColor: cx(V4.slate700, L4.cardBorder),
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    minHeight: 21,
  },
  pagSelectText: { color: cx('#FFFFFF', L4.body), fontSize: 10, lineHeight: 15, fontFamily: monoFamily('400') },
  pagSizesSheet: { flexDirection: 'row', gap: 4, flexWrap: 'wrap', width: '100%' },
  pagSizeOpt: {
    borderWidth: 1,
    borderColor: cx(V4.slate700, L4.cardBorder),
    borderRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: cx(V4.slate900, '#FFFFFF'),
  },
  pagSizeOptActive: { backgroundColor: cx(V4.red600, L4.red600), borderColor: cx(V4.red600, L4.red600) },
  pagSizeOptText: { color: cx('#FFFFFF', L4.body), fontSize: 10, fontFamily: monoFamily('400') },
  pagSizeOptTextActive: { color: '#FFFFFF' },
  pagNavRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pagNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: cx(V4.slate700, L4.cardBorder),
    borderRadius: 10,
    paddingVertical: 4,
    paddingHorizontal: 10,
    minHeight: 22,
    minWidth: 34,
  },
  pagDisabled: { opacity: 0.3 },
  pagPageRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pagInput: {
    backgroundColor: cx(V4.slate900, '#FFFFFF'),
    borderWidth: 1,
    borderColor: cx(V4.slate700, L4.cardBorder),
    borderRadius: 4,
    color: cx('#FFFFFF', L4.body),
    fontSize: 10,
    fontFamily: monoFamily('400'),
    width: 40,
    minHeight: 21,
    paddingVertical: 2,
    paddingHorizontal: 6,
    textAlign: 'center',
  },
  pagTotal: { color: cx('#FFFFFF', L4.body), fontSize: 10, lineHeight: 15, fontFamily: monoFamily('400') },

  // Upload modal (web UploadModal: overlay fixed inset-0 bg-slate-950/80, card
  // max-w-md=428 rounded-2xl bg-slate-900 border-slate-800)
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    width: '92%',
    maxWidth: 428,
    maxHeight: '90%',
    backgroundColor: '#0F172A', // slate-900
    borderWidth: 1,
    borderColor: '#1E293B', // slate-800
    borderRadius: 16, // rounded-2xl
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  modalTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  modalClose: { padding: 2, borderRadius: 8 },
  modalBody: { flexGrow: 0 },
  modalBodyContent: { padding: 16, gap: 12 },
  modalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  modalCancelBtn: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1E293B', // slate-800
    backgroundColor: '#0B1220',
    paddingHorizontal: 16,
  },
  modalCancelText: { color: theme.slate300, fontSize: 12, fontWeight: '800' }, // slate-300
  modalSubmitBtn: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    borderRadius: 10,
    backgroundColor: '#DC2626', // red-600
    paddingHorizontal: 16,
  },
  modalSubmitText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  modalBtnDisabled: { opacity: 0.5 },
  howToBox: {
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  howToTitle: { color: theme.foreground, fontSize: 11, fontWeight: '800', marginBottom: 2 },
  howToLine: { color: theme.mutedForeground, fontSize: 10, lineHeight: 14 },
  howToStrong: { color: theme.danger, fontWeight: '700' },
  howToPink: { color: theme.pink400, fontWeight: '700' }, // web Instagram Reels text-pink-400
  howToAmber: { color: theme.goldBright, fontWeight: '700' },
  input: {
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: theme.foreground,
    fontSize: 13,
    marginTop: 6,
  },
  // CL6 (web upload-modal.tsx:70): idle text-slate-600, low text-red-400
  charCount: { color: theme.slate600, fontSize: 9, alignSelf: 'flex-end', marginTop: 2 },
  charCountLow: { color: theme.red400 },
  chipRow: { flexDirection: 'row', gap: 6, marginTop: 6 },
  platformChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardAlt,
  },
  platformChipActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  platformText: { color: theme.mutedForeground, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  platformTextActive: { color: theme.primaryForeground },
  twoCol: { flexDirection: 'row', gap: 8 },
  reviewNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: `${theme.border}88`,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  reviewNoticeText: { color: theme.mutedForeground, fontSize: 10, flex: 1 },

  // CL2 (web upload-modal.tsx:50): guidelines card — border-amber-500/20
  // bg-amber-500/5 (rounded-xl p-3).
  guidelinesCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(245,158,11,0.2)',
    backgroundColor: 'rgba(245,158,11,0.05)',
    padding: 10,
    gap: 3,
  },
  // CL1 (web upload-modal.tsx:51): "✅ What to share:" = text-emerald-400.
  guidelinesShareTitle: { color: theme.emerald400, fontSize: 11, fontWeight: '800', marginBottom: 3 },
  guidelinesNoTitle: { color: theme.red400, fontSize: 11, fontWeight: '800', marginTop: 6, marginBottom: 3 },
  guidelinesLine: { color: theme.slate400, fontSize: 9, lineHeight: 13 },
  guidelinesDim: { color: theme.slate500 },
  guidelinesExample: { color: theme.slate300 },
  });
}

export default ClipsPanel;
