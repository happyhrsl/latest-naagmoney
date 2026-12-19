// ============================================================================
// AdminPanel.tsx — operator console (role === 'admin' only)
// ============================================================================
// Full parity with the web admin (venom-arena-client panels/admin-panel.tsx):
// 19 web tabs — overview · monitor · revenue · analytics (Player Stats) ·
// economy-health · pass · ads · cheat · championship · clan-stats · arena-util
// (Arenas) · errors · moderation · clips · players · clans · economy
// (Transactions) · audit · guide — plus a native CONFIG tab (the web hosts the
// game-config editor at the separate /admin route; native embeds it here).
//
// Endpoint map (all fetched through @/lib/api — cookie session + CSRF):
//   OVERVIEW            — static (no requests)
//   MONITOR             — GET /api/admin/monitor, silent 5s poll
//   REVENUE/PLAYER STATS/ECONOMY HEALTH/PASS/ADS/CHEAT LOG/CHAMPIONSHIP/
//   CLAN STATS/ARENAS/ERRORS/MODERATION — GET /api/admin/dashboard, 30s poll (server caches 30s — ADMIN-DASH-CACHE)
//   CLIPS               — GET/POST/PUT /api/clips/admin
//   PLAYERS             — GET /api/admin/search-players, POST modify-chips/ban
//   CLANS               — GET /api/admin/clans, POST /api/admin/clans actions
//   TRANSACTIONS        — GET/POST /api/admin/economy
//   AUDIT               — GET /api/admin/audit-logs
//   GUIDE               — static 10-section ops manual (port of web guide/*)
//   CONFIG              — GET/PUT /api/admin/config, POST /api/admin/config/seed
//
// All payloads are rendered defensively. Every destructive action goes through
// a confirm Modal (never Alert.alert). Long lists are capped with maxHeight +
// ScrollView. POST bodies are byte-exact with the web call sites.

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Pressable,
  TextInput,
  Modal,
  Switch,
  ScrollView,
  Image,
  StyleSheet,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Text } from '@/components/AppText';
import { apiJson, ApiError } from '@/lib/api';
import {
  theme,
  Panel,
  MicroLabel,
  GoldButton,
  GhostButton,
  ChipBadge,
  Loading,
  EmptyState,
  Row,
  Stat,
} from '@/components/ui';
import { MONO, monoFamily } from '@/lib/fonts';
import { useAuth } from '@/state/AuthProvider';
import { chipShort, formatChipsShort } from '@/lib/format-chips';
import { countryFlag } from '@/lib/game-config';
import { PASS_PLANS, formatUsd } from '@/lib/pass-catalog';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import { PlayerInspectorModal } from '@/components/modals/PlayerInspectorModal';
// STN-14 header / quick-action / info-card icons (lucide parity — @/lib/icons)
import {
  BookOpenIcon,
  FilmIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShieldIcon,
  UsersIcon,
} from '@/lib/icons';

type AdminTab =
  | 'overview'
  | 'monitor'
  | 'revenue'
  | 'analytics'
  | 'economy-health'
  | 'pass'
  | 'ads'
  | 'cheat'
  | 'championship'
  | 'clan-stats'
  | 'arena-util'
  | 'errors'
  | 'moderation'
  | 'clips'
  | 'players'
  | 'clans'
  | 'economy'
  | 'audit'
  | 'guide'
  | 'config';

// Same ids + labels as web admin-panel.tsx lines 23-43 (+ native-only Config).
const ADMIN_TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'monitor', label: 'Monitor' },
  { id: 'revenue', label: 'Revenue' },
  { id: 'analytics', label: 'Player Stats' },
  { id: 'economy-health', label: 'Economy Health' },
  { id: 'pass', label: 'Pass' },
  { id: 'ads', label: 'Ads' },
  { id: 'cheat', label: 'Cheat Log' },
  { id: 'championship', label: 'Championship' },
  { id: 'clan-stats', label: 'Clan Stats' },
  { id: 'arena-util', label: 'Arenas' },
  { id: 'errors', label: 'Errors' },
  { id: 'moderation', label: 'Moderation' },
  { id: 'clips', label: 'Clips' },
  { id: 'players', label: 'Players' },
  { id: 'clans', label: 'Clans' },
  { id: 'economy', label: 'Transactions' },
  { id: 'audit', label: 'Audit' },
  { id: 'guide', label: 'Guide' },
  { id: 'config', label: 'Config' },
];

const ANALYTICS_TABS: AdminTab[] = [
  'revenue',
  'analytics',
  'economy-health',
  'pass',
  'ads',
  'cheat',
  'championship',
  'clan-stats',
  'arena-util',
  'errors',
  'moderation',
];

// Web Pagination default options (ui/pagination.tsx).
const PAGE_SIZE_OPTIONS: number[] = [25, 50, 100, 250];

// ─── Web clips-tab.tsx status tabs + economy-tab.tsx filter option lists ─────

const CLIP_STATUS_TABS = ['pending', 'approved', 'rejected', 'all'] as const;
type ClipStatusTab = (typeof CLIP_STATUS_TABS)[number];

const ECON_STORES: Array<{ value: string; label: string }> = [
  { value: '', label: 'All stores' },
  { value: 'admin', label: 'admin' },
  { value: 'play', label: 'play' },
  { value: 'appstore', label: 'appstore' },
];
const ECON_REASONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All reasons' },
  { value: 'pass_grant', label: 'pass_grant' },
  { value: 'admin_grant', label: 'admin_grant' },
  { value: 'admin_revoke', label: 'admin_revoke' },
  { value: 'jade_corridor_join', label: 'jade_corridor_join' },
];
const ECON_COS_TYPES: Array<{ value: string; label: string }> = [
  { value: '', label: 'All types' },
  { value: 'skin', label: 'Shop Skin' },
  { value: 'elite-pass', label: 'Elite Pass' },
  { value: 'pass-cosmetic', label: 'Pass Cosmetic' },
  { value: 'pass-chip', label: 'Pass Chips' },
];
const COS_TYPE_TONE: Record<string, 'gold' | 'green' | 'muted'> = {
  skin: 'green',
  'elite-pass': 'gold',
  'pass-cosmetic': 'gold',
  'pass-chip': 'gold',
};
// Web audit-tab.tsx action filter options.
const AUDIT_ACTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'All actions' },
  { value: 'ban', label: 'ban' },
  { value: 'unban', label: 'unban' },
  { value: 'modify_chips', label: 'modify_chips' },
  { value: 'clan_disband', label: 'clan_disband' },
  { value: 'clan_kick', label: 'clan_kick' },
  { value: 'clan_set_chips', label: 'clan_set_chips' },
  { value: 'config_update', label: 'config_update' },
  { value: 'clip_approve', label: 'clip_approve' },
  { value: 'clip_reject', label: 'clip_reject' },
  { value: 'hof_induct', label: 'hof_induct' },
];

// ─── Defensive payload interfaces (the server owns these shapes) ─────────────

interface AdminPlayer {
  userTag?: string;
  name?: string;
  bankedChips?: number;
  banned?: boolean;
  country?: string;
  level?: number;
  clanTag?: string | null;
  lastSeenAt?: string;
  email?: string | null;
  emailVerified?: boolean;
  oauthProvider?: string | null;
  hasPin?: boolean;
  [key: string]: unknown;
}

interface PendingAction {
  kind: 'chips' | 'remove' | 'ban';
  p: AdminPlayer;
}

interface AdminClip {
  id?: string;
  title?: string;
  description?: string;
  platform?: string;
  url?: string;
  thumbnailUrl?: string | null;
  chipsExtracted?: number;
  kills?: number;
  arenaName?: string;
  featured?: boolean;
  cardType?: string;
  status?: string;
  reviewedAt?: string | null;
  createdAt?: string;
  player?: { name?: string; userTag?: string; country?: string; level?: number } | null;
  [key: string]: unknown;
}

interface AdminClan {
  tag?: string;
  name?: string;
  emblem?: string;
  description?: string;
  level?: number;
  xp?: number;
  totalDeposited?: number;
  bankedChips?: number;
  memberCount?: number;
  createdAt?: string;
  [key: string]: unknown;
}

interface ClanMember {
  id?: string;
  userTag?: string;
  name?: string;
  avatar?: string | null;
  clanRank?: string | null;
  level?: number;
  bankedChips?: number;
  lifetimeKills?: number;
  lifetimeDeaths?: number;
  joinedAt?: string;
  [key: string]: unknown;
}

interface AuditEntry {
  id?: string;
  adminTag?: string;
  action?: string;
  targetType?: string | null;
  targetId?: string | null;
  details?: Record<string, unknown> | null;
  createdAt?: string;
  [key: string]: unknown;
}

interface ConfigItem {
  id?: string;
  key?: string;
  value?: unknown;
  label?: string;
  category?: string;
  order?: number;
  type?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

/** Generic two-step confirm descriptor (disband / kick / revoke / bulk / reset / seed…). */
interface ConfirmAsk {
  title: string;
  body: string;
  danger?: boolean;
  confirmLabel?: string;
  /** When set, the confirm input must exactly match this text (web "type RESET"). */
  requireText?: string;
  run: () => Promise<void>;
}

// ─── Defensive helpers ───────────────────────────────────────────────────────

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = '—'): string {
  if (typeof v === 'string' && v.length > 0) return v;
  if (typeof v === 'number' && isFinite(v)) return String(v);
  return fallback;
}

function objList(v: unknown, key: string): Array<Record<string, unknown>> {
  const raw = Array.isArray(v)
    ? v
    : isObj(v) && Array.isArray(v[key])
      ? v[key]
      : [];
  return raw.filter(isObj);
}

function pickStr(r: Record<string, unknown>, keys: string[], fallback: string): string {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === 'string' && v.length > 0) return v;
    if (typeof v === 'number' && isFinite(v)) return String(v);
  }
  return fallback;
}

/** Nested-object getter (dashboard/monitor/economy payloads are deeply nested). */
function subObj(root: Record<string, unknown> | null | undefined, key: string): Record<string, unknown> | null {
  if (!root) return null;
  const v = root[key];
  return isObj(v) ? v : null;
}

/** Nested-array getter with per-item object filtering. */
function subArr(root: Record<string, unknown> | null | undefined, key: string): Array<Record<string, unknown>> {
  if (!root) return [];
  const v = root[key];
  return Array.isArray(v) ? v.filter(isObj) : [];
}

function optStr(root: Record<string, unknown> | null | undefined, key: string): string | null {
  const v = root?.[key];
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function boolOf(root: Record<string, unknown> | null | undefined, key: string, fallback = false): boolean {
  const v = root?.[key];
  return typeof v === 'boolean' ? v : fallback;
}

function valueText(key: string, v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'YES' : 'NO';
  if (typeof v === 'number') return /chip/i.test(key) ? chipShort(v) : v.toLocaleString();
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v).slice(0, 80);
  } catch {
    return '[unprintable]';
  }
}

// ─── Formatting helpers (ports of web _format-helpers.ts / analytics fmt*) ──

/** Web analytics-tabs.tsx fmtMoney(). */
function fmtMoney(v: number): string {
  return `$${(Number.isFinite(v) ? v : 0).toFixed(2)}`;
}

/** Web analytics-tabs.tsx fmtNum(). */
function fmtNum(v: number): string {
  return (Number.isFinite(v) ? v : 0).toLocaleString();
}

/** Web economy-tab.tsx fmtUsdMicros(). */
function fmtUsdMicros(m: number): string {
  return `$${((Number.isFinite(m) ? m : 0) / 1_000_000).toFixed(2)}`;
}

/** Web _format-helpers.ts fmtWhen(). */
function fmtWhen(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
}

/** Web _format-helpers.ts fmtDaysLeft(). */
function fmtDaysLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (isNaN(ms) || ms <= 0) return 'expired';
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  return d > 0 ? `${d}d ${h}h left` : `${h}h left`;
}

/** Web clans-tab.tsx formatNumber(). */
function shortNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toLocaleString();
}

/** Web clans-tab.tsx xpForLevel(). */
function xpForLevel(level: number): number {
  return Math.floor(500 * Math.pow(level, 1.6));
}

/** Web audit-tab.tsx summarize(). */
function summarizeDetails(details: Record<string, unknown> | null | undefined): string {
  if (!details) return '';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(details)) {
    const val = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
    parts.push(`${k}=${val.length > 80 ? `${val.slice(0, 80)}…` : val}`);
  }
  return parts.join(' · ');
}

/** Append an alpha byte to a 6-digit hex color (#RRGGBBAA — RN-native). */
function withAlpha(hex: string, alpha: number): string {
  const h = hex.startsWith('#') ? hex.slice(1, 7) : hex.slice(0, 6);
  return `#${h}${alpha.toString(16).padStart(2, '0')}`;
}

/** Web monitor-tab formatUptime() — exact port. */
function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** Web lib/date-utils timeAgo() — exact port (as in PlayerInspectorModal). */
function timeAgo(date: string): string {
  const then = new Date(date).getTime();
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

// ─── Row badges (port of web player-list.tsx AuthBadge + PIN badge) ──────────

type BadgeTone = 'bronze' | 'green' | 'amber' | 'muted' | 'info';

const BADGE_TONES: Record<BadgeTone, { bg: string; fg: string }> = {
  bronze: { bg: withAlpha(theme.bronze, 0x1a), fg: theme.bronze },
  green: { bg: withAlpha(theme.success, 0x1a), fg: theme.success },
  amber: { bg: withAlpha(theme.warning, 0x1a), fg: theme.warning },
  muted: { bg: withAlpha(theme.slate500, 0x1a), fg: theme.mutedForeground },
  info: { bg: withAlpha(theme.info, 0x1a), fg: theme.info },
};

function MiniBadge({ label, tone }: { label: string; tone: BadgeTone }) {
  const c = BADGE_TONES[tone];
  return (
    <View style={[styles.miniBadge, { backgroundColor: c.bg }]}>
      <Text style={[styles.miniBadgeText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

/** Web player-list.tsx AuthBadge — OAuth > Email (✓/⚠) > Guest. */
function authBadgeInfo(p: AdminPlayer): { label: string; tone: BadgeTone } {
  if (typeof p.oauthProvider === 'string' && p.oauthProvider.length > 0) {
    const label = p.oauthProvider.charAt(0).toUpperCase() + p.oauthProvider.slice(1);
    return { label, tone: 'bronze' };
  }
  if (typeof p.email === 'string' && p.email.length > 0) {
    return p.emailVerified === true
      ? { label: 'Email ✓', tone: 'green' }
      : { label: 'Email ⚠', tone: 'amber' };
  }
  return { label: 'Guest', tone: 'muted' };
}

/** Web monitor-tab.tsx StatusBadge — online/degraded/offline. */
function StatusBadge({ status }: { status: string }) {
  const s = String(status).toLowerCase();
  const color = s === 'online' ? theme.success : s === 'degraded' ? theme.warning : theme.danger;
  const label = s === 'online' ? 'ONLINE' : s === 'degraded' ? 'DEGRADED' : 'OFFLINE';
  return (
    <View style={[styles.miniBadge, { backgroundColor: withAlpha(color, 0x24) }]}>
      <Text style={[styles.miniBadgeText, { color }]}>{label}</Text>
    </View>
  );
}

/** Clip status badge — web clips-tab.tsx StatusBadge tones. */
function ClipStatusBadge({ status }: { status: string }) {
  const s = String(status).toLowerCase();
  const tone: BadgeTone = s === 'approved' ? 'green' : s === 'rejected' ? 'muted' : s === 'pending' ? 'amber' : 'amber';
  return <MiniBadge label={s.toUpperCase() || 'PENDING'} tone={tone} />;
}

/** Clan rank badge — web clans-tab.tsx RankBadge. */
function RankBadge({ rank }: { rank: string | null }) {
  if (rank === 'Leader') return <MiniBadge label="Leader" tone="amber" />;
  if (rank === 'Co-Leader') return <MiniBadge label="Co-Leader" tone="green" />;
  return <MiniBadge label="Member" tone="muted" />;
}

/** Audit action badge — web audit-tab.tsx ACTION_COLORS. */
function AuditActionBadge({ action }: { action: string }) {
  const tone: BadgeTone =
    action === 'ban'
      ? 'muted' // red — rendered via ChipBadge below for the red tone
      : action === 'unban'
        ? 'green'
        : action === 'modify_chips'
          ? 'amber'
          : action === 'config_update' || action === 'config_seed'
            ? 'info'
            : 'muted';
  if (action === 'ban') return <ChipBadge label={action} tone="red" />;
  return <MiniBadge label={action} tone={tone} />;
}

// ─── Pagination nav button ───────────────────────────────────────────────────

function PageNavBtn({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.pageNavBtn,
        disabled && styles.pageNavBtnDisabled,
        !disabled && pressed && { opacity: 0.85 },
      ]}
    >
      <Text style={styles.pageNavText}>{label}</Text>
    </Pressable>
  );
}

// ─── Danger button (ban actions + destructive confirms; supports disabled/small) ──

function DangerButton({
  label,
  onPress,
  disabled,
  small,
  style,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.dangerBtn,
        small && styles.actionBtn,
        disabled && styles.btnDisabled,
        pressed && !disabled && { opacity: 0.8 },
        style,
      ]}
    >
      <Text style={styles.dangerBtnText}>{label}</Text>
    </Pressable>
  );
}

// ─── Ghost button variant with disabled/small support (the ui.tsx GhostButton
//     primitive only takes label/onPress/style — admin flows need disabled). ──

function AdminGhostButton({
  label,
  onPress,
  disabled,
  small,
  style,
}: {
  label: string;
  onPress?: () => void;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.ghostBtn,
        small && styles.actionBtn,
        disabled && styles.btnDisabled,
        pressed && !disabled && { opacity: 0.85 },
        style,
      ]}
    >
      <Text style={styles.ghostBtnText}>{label}</Text>
    </Pressable>
  );
}

// ─── Gmail-style pagination footer (port of web ui/pagination.tsx) ───────────
// "Showing X–Y of Z", per-page selector 25/50/100/250, "Page X of Y" + jump
// input, Prev/Next. Shared by Players / Clips / Clans / Transactions / Audit.

function PagFooter({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const [pageInput, setPageInput] = useState(String(safePage));

  // Keep the jump-to-page input in sync with the committed page.
  useEffect(() => {
    setPageInput(String(Math.min(Math.max(1, page), totalPages)));
  }, [page, totalPages]);

  const startItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, total);

  const commitPageInput = () => {
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && n >= 1 && n <= totalPages) {
      haptic('tickOn');
      playSfx('click');
      onPage(n);
    } else {
      // Reset to current page on invalid input (web behavior)
      setPageInput(String(safePage));
    }
  };

  return (
    <Panel style={{ gap: 10 }}>
      <Row
        left={
          <Text style={styles.pageInfo} numberOfLines={1}>
            {total === 0
              ? 'No items'
              : `Showing ${startItem.toLocaleString()}–${endItem.toLocaleString()} of ${total.toLocaleString()}`}
          </Text>
        }
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MicroLabel style={{ letterSpacing: 1 }}>Per page</MicroLabel>
            {PAGE_SIZE_OPTIONS.map((n) => (
              <Pressable
                key={n}
                onPress={() => {
                  if (pageSize !== n) {
                    haptic('tickOn');
                    playSfx('click');
                    onPageSize(n);
                  }
                }}
                style={[styles.pageSizeChip, pageSize === n && styles.pageSizeChipActive]}
              >
                <Text style={[styles.pageSizeText, pageSize === n && styles.pageSizeTextActive]}>{n}</Text>
              </Pressable>
            ))}
          </View>
        }
      />
      <Row
        left={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MicroLabel style={{ letterSpacing: 1 }}>Page</MicroLabel>
            <TextInput
              style={styles.pageInput}
              value={pageInput}
              onChangeText={(t) => setPageInput(t.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              onBlur={commitPageInput}
              onSubmitEditing={commitPageInput}
              returnKeyType="done"
            />
            <MicroLabel style={{ letterSpacing: 1 }}>of</MicroLabel>
            <Text style={styles.pageTotal}>{totalPages.toLocaleString()}</Text>
          </View>
        }
        right={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <PageNavBtn
              label="PREV"
              disabled={safePage <= 1}
              onPress={() => {
                haptic('tickOn');
                playSfx('click');
                onPage(safePage - 1);
              }}
            />
            <PageNavBtn
              label="NEXT"
              disabled={safePage >= totalPages}
              onPress={() => {
                haptic('tickOn');
                playSfx('click');
                onPage(safePage + 1);
              }}
            />
          </View>
        }
      />
    </Panel>
  );
}

// ─── Filter chip row (select replacement — no picker dependency) ─────────────

function ChipSelect({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: string; label: string }>;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <View style={styles.chipRow}>
      {options.map((o) => (
        <Pressable
          key={o.value}
          onPress={() => {
            if (o.value !== value) {
              haptic('tickOn');
              playSfx('click');
              onChange(o.value);
            }
          }}
          style={[styles.chipItem, value === o.value && styles.chipItemActive]}
        >
          <Text style={[styles.chipText, value === o.value && styles.chipTextActive]}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// ─── Analytics metric card (web analytics-tabs.tsx Metric) ───────────────────

function MetricCard({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: string;
}) {
  return (
    <View style={styles.metricCard}>
      <MicroLabel style={styles.metricLabel}>{label}</MicroLabel>
      <Text style={[styles.metricValue, tone ? { color: tone } : null]} numberOfLines={1}>
        {value}
      </Text>
      {sub ? (
        <Text style={styles.metricSub} numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

function MetricRow({ children }: { children: React.ReactNode }) {
  return <View style={styles.metricRow}>{children}</View>;
}

/** Progress bar row (pass tiers / ad platforms / arena fill). */
function BarRow({
  label,
  right,
  pct,
  color,
}: {
  label: string;
  right: string;
  pct: number;
  color: string;
}) {
  return (
    <View style={{ gap: 3 }}>
      <Row
        left={
          <Text style={styles.guideText} numberOfLines={1}>
            {label}
          </Text>
        }
        right={
          <Text style={styles.monVal} numberOfLines={1}>
            {right}
          </Text>
        }
      />
      <View style={styles.barTrack}>
        <View
          style={[
            styles.barFill,
            { width: `${Math.min(100, Math.max(0, pct))}%` as DimensionValue, backgroundColor: color },
          ]}
        />
      </View>
    </View>
  );
}

// ─── GUIDE — static 10-section ops manual (verbatim port of web guide/*) ─────

type GuideBlock =
  | { kind: 'h'; text: string }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'num'; items: string[] }
  | { kind: 'table'; rows: Array<[string, string, string?]> }
  | { kind: 'plans' }
  | { kind: 'note'; text: string }
  | { kind: 'info'; text: string };

interface GuideSection {
  id: string;
  title: string;
  blocks: GuideBlock[];
}

const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: 'access-auth',
    title: 'Access & Authentication',
    blocks: [
      { kind: 'h', text: 'How Admin Role Works' },
      {
        kind: 'bullets',
        items: [
          'The admin role is stored in the Player.role field in the database.',
          'Accepted values: USER, ADMIN.',
          "On login, the JWT token includes the role claim. Every admin API route verifies the JWT and checks role === 'ADMIN'.",
          'The token is stored in an httpOnly cookie — it cannot be tampered with client-side.',
        ],
      },
      { kind: 'h', text: 'How to Promote a Player to Admin' },
      {
        kind: 'bullets',
        items: [
          'Only an existing admin can promote another player — and there is no UI control or API endpoint for role changes. The Players tab shows a read-only role badge.',
          "Update the player's role field to ADMIN in the database (Prisma). The change takes effect on their next login/session mint.",
        ],
      },
      { kind: 'h', text: 'How to Revoke Admin Access' },
      {
        kind: 'bullets',
        items: [
          'Set the role field back to USER in the database (no endpoint exists for this).',
          'To force-invalidate their session immediately, also increment their tokenVersion — their current JWT fails verification on the next request.',
        ],
      },
      { kind: 'h', text: 'Admin API Endpoints' },
      {
        kind: 'table',
        rows: [
          ['GET /api/admin/search-players', 'List/search players'],
          ['GET /api/admin/players/[userTag]', 'Player detail with stats'],
          ['POST /api/admin/modify-chips', 'Adjust player chips'],
          ['POST /api/admin/ban', 'Ban / unban a player'],
          ['POST /api/admin/verify-email', "Manually verify a player's email"],
          ['GET /api/admin/clans', 'List/search clans'],
          [
            'POST /api/admin/clans',
            'Clan actions: disband, edit, setLevel, setXp, setChips, setTotalDep, members, kick, promote',
          ],
          ['GET /api/clips/admin', 'List clips for moderation'],
          ['POST /api/clips/admin', 'Approve / reject / feature a clip'],
          ['GET /api/admin/economy', 'Economy views + pass/ticket status'],
          [
            'POST /api/admin/economy',
            'Economy actions: grant_pass, revoke_pass, set_tickets, clear_ad_unlock, cyber_*, claims_*, force_wallet_reset',
          ],
          ['GET /api/admin/audit-logs', 'Admin audit log (Audit tab)'],
          ['POST /api/admin/championship/finalize', 'Finalize championship year'],
          ['GET /api/admin/config', 'Read game configuration'],
          ['PUT /api/admin/config', 'Update game configuration'],
        ],
      },
      {
        kind: 'bullets',
        items: [
          "There is NO /api/admin/matches or /api/admin/stats endpoint — match history lives in each player's detail panel, platform stats on the Overview tab.",
        ],
      },
    ],
  },
  {
    id: 'player-management',
    title: 'Player Management',
    blocks: [
      { kind: 'h', text: 'Viewing & Searching Players' },
      {
        kind: 'bullets',
        items: [
          'The Players tab supports search by name or userTag.',
          'Search is debounced at 300ms to reduce API load.',
          'A toggle/filter is available to show banned players only.',
          'Clicking a player opens a detail panel with full stats, cosmetics, social links, and history.',
        ],
      },
      { kind: 'h', text: 'Banning Players' },
      {
        kind: 'bullets',
        items: [
          'Bans are permanent and enforced at the auth middleware level.',
          'Open the player detail → click the Ban button. Bans are permanent — there is no expiry system.',
          'Cannot ban admins. The API will reject the request.',
          'Banned players are blocked at the auth middleware level and cannot access any game endpoint.',
          'To unban, use the Unban button on the player detail (visible only for banned players).',
        ],
      },
      { kind: 'h', text: 'Chip Adjustment' },
      {
        kind: 'bullets',
        items: [
          'Open the player detail → locate the chip adjustment section (POST /api/admin/modify-chips with the player tag + amount).',
          'Enter a numeric amount, then click Add or Remove.',
          'Positive values add chips; negative values remove chips.',
          'Chip balance is clamped at 0 — it will never go negative from an adjustment.',
          'All chip operations are wrapped in database transactions and logged.',
        ],
      },
      { kind: 'h', text: 'Email Verification (Players tab)' },
      {
        kind: 'bullets',
        items: [
          'Unverified registered accounts show a Verify Email control in the Players tab row actions (POST /api/admin/verify-email).',
          'Use it when a player completed registration but never received (or lost access to) the verification mail. It only marks the email verified — the +850 bonus is NOT granted by this action; it flows through the normal verification path once the flag is set, so the player can still complete it legitimately.',
        ],
      },
      { kind: 'h', text: 'Audit Trail (Audit tab)' },
      {
        kind: 'bullets',
        items: [
          'Every admin action (chips, bans, pass grants/revokes, ticket adjustments, cyber/claims fixes, clan actions, wallet resets…) is written to the audit log — read it in the admin panel\'s Audit tab (GET /api/admin/audit-logs), newest first. Start every dispute investigation here: it shows who did what, to whom, and the previous → new values.',
        ],
      },
      { kind: 'h', text: 'Ad-Free Pass & Tickets Support (player detail → Pass & Tickets)' },
      {
        kind: 'bullets',
        items: [
          "Inside a player's detail panel, the Pass & Tickets card shows their live entitlement state: Ad-Free Pass (time left), Ad Window (the 10-minute ad-unlock window), and Tickets balance — plus their pass-order history (store, SKU, duration, tickets granted) and ticket ledger (every ± ticket with reason).",
          'Grant (grant_pass): pick any SKU from the pass matrix (5d → 1y) and grant it — time stacks on top of any existing expiry and the bundled tickets are credited, exactly like a real purchase. Store is recorded as admin.',
          'Revoke (revoke_pass, two-step confirm): clears adFreeUntil immediately. Tickets are NOT removed and order history is preserved (grant history stays queryable).',
          '± Tickets (set_tickets): enter a non-zero integer delta (e.g. +10 / -5). Every adjustment writes a ledger row (admin_grant / admin_revoke).',
          'Clear window (clear_ad_unlock): resets a stuck 10-minute ad-unlock window (only visible while a window is active).',
          'All four actions are audit-logged with previous → new values. Purchase disputes: cross-check the pass orders in the Economy tab → Pass Orders view.',
        ],
      },
      { kind: 'h', text: 'Referral support (player detail → Referral card)' },
      {
        kind: 'bullets',
        items: [
          "Every player dossier shows a Referral card (only when the player has a code): their referral code, who brought them in (Referred by — with the referrer's tag, payout status and N/5 match progress), and their full Referred players list (tag, status, N/5 matches, and the +2,500c payout once claimed).",
          'Use it for "my referral never paid out" tickets: the payout fires automatically on the referred player\'s 5th match — if their row shows fewer than 5 matches, the player simply hasn\'t crossed the threshold yet. Codes can only be attached during registration (the API rejects post-registration attachments) — missing codes cannot be added retroactively.',
        ],
      },
      {
        kind: 'note',
        text: 'Chip adjustments bypass the normal economy flow. Use sparingly and always document the reason in your admin notes.',
      },
    ],
  },
  {
    id: 'content-moderation',
    title: 'Content Moderation',
    blocks: [
      { kind: 'h', text: 'Clip Submission Workflow' },
      {
        kind: 'bullets',
        items: [
          'Players submit clips from the Highlights tab via the Share Clip button (logged-in players only).',
          'New clips enter PENDING status and are not visible to other players.',
          'Admins review and either approve (shows in public feed) or reject (hidden but retained for audit).',
        ],
      },
      { kind: 'h', text: 'Match Cards (Auto-Generated)' },
      {
        kind: 'bullets',
        items: [
          'Match cards are auto-generated by the system at match end.',
          'These are auto-approved and do not require manual moderation.',
        ],
      },
      { kind: 'h', text: 'How to Moderate' },
      {
        kind: 'bullets',
        items: [
          'Open the Clips tab in this admin panel (header shows an amber N pending badge whenever the queue is not empty).',
          'Filter by status — Pending, Approved, Rejected, or All — each tab shows its live count. Oldest pending clips are listed first.',
          'Click a clip in the list to open its detail panel: video preview, description, player, platform, arena, chips, kills, and the source URL.',
          'Click Approve to publish to the public feed, or Reject to hide it. Both actions stamp the reviewer and time on the clip and write an audit-log entry.',
          'Use Approve All / Reject All (Pending tab only) to bulk-process the whole queue in one click — also audit-logged as a single entry.',
          'For approved clips, a Feature ★ button appears — click it to pin the clip as the Top Play spotlight on the Highlights feed. Click again (Unfeature) to release it. Every featured clip stays pinned until unfeatured — unfeature the old one when featuring a new one for best results.',
        ],
      },
      {
        kind: 'info',
        text: 'Target: review all pending clips within 24 hours of submission. Rejected clips are preserved in the database for audit purposes — they are never deleted.',
      },
    ],
  },
  {
    id: 'economy-overview',
    title: 'Economy Overview',
    blocks: [
      { kind: 'h', text: 'Chip Faucets (Inflows)' },
      {
        kind: 'table',
        rows: [
          ['Daily Claim', 'Base amount once per day, scales with streak', 'streak freeze available'],
          ['Hourly Claim', 'Smaller amount, available every hour', 'reduced vs daily'],
          ['Video Reward', '50c per watched ad in Claims → Bonus tab', '12/day cap — 600c max/day'],
          ['Match Extracts', 'Chips extracted from arena to bank', 'varies by performance'],
          ['Promo Codes', 'One-time redemption via code entry', 'single use per code per player'],
          ['Referrals', '2,500c to BOTH players once the referred player completes 5 matches', 'code entry at registration only'],
        ],
      },
      { kind: 'h', text: 'Chip Drains (Outflows)' },
      {
        kind: 'table',
        rows: [
          ['Match Arena Entry', 'Entry fee deducted before match starts', 'primary drain'],
          ['Cosmetics', 'Skins purchased in the Shop & Lab', 'NOT counted as losses'],
          ['Elite Cyber Pass', '100,000c one-time purchase to unlock elite track', 'server-validated, persistent'],
          ['Gifts', 'Chips spent sending gifts to other players', 'sender loses, receiver gains'],
          ['Clan Deposits', 'Player-initiated deposits to clan treasury', 'withdrawable + payouts exist'],
        ],
      },
      { kind: 'h', text: 'Season Pass (Cyber Pass)' },
      {
        kind: 'bullets',
        items: [
          'Fully server-enforced. DB fields: hasElitePass, passXp, passXpToday/passXpDate (daily cap), passClaimedFree, passClaimedElite.',
          '20 tiers tied to Pass XP (NOT player levels) — Tier 1 = 0, Tier 20 = 55,000 total Pass XP. Pass XP = 50% of match XP, capped at 1,500/day (UTC); daily challenge claims add +25 (same cap). Every tier unlocks a free + elite skin; 7 tiers per track also pay a chip bonus.',
          'Elite unlock: POST /api/season-pass/unlock-elite — deducts 100K chips atomically.',
          'Claim: POST /api/season-pass/claim — validates Pass XP, track, prevents double-claim, adds cosmetic to unlockedSkins.',
          'Cyber Pass support tools (Transactions tab): search a player tag to load their pass dossier (elite status, tier, Pass XP, daily cap, claimed tiers). Actions — Comp Elite Pass (cyber_grant_elite, no chip cost), Set Pass XP (cyber_set_xp, absolute 0–1,000,000), Unclaim tier (cyber_unclaim, re-opens a claim; already-granted chips/cosmetics are NOT clawed back). All three are audit-logged.',
          '40 pass-exclusive cosmetics (20 free + 20 elite) defined in game-config.ts — never available in the regular Shop.',
          'Pass cosmetic purchases do NOT count as losses (same rule as regular cosmetics).',
        ],
      },
      { kind: 'h', text: 'Daily Claims support (Transactions tab → player dossier)' },
      {
        kind: 'bullets',
        items: [
          'Same dossier lookup as Cyber Pass. Search a player tag and scroll to the Daily Claims support card: live readout of their streak, last daily claim day, freezes held, last hourly claim, plus their 5 most recent daily claims (day · streak · reward).',
          'Set streak (claims_set_streak, absolute 0–365): repairs a wrongly-broken streak. Affects the next claim\'s cycle position and milestone timing; chips are NOT touched. Setting to 0 is how you force-reset an abuser\'s streak.',
          'Set claim day (claims_set_last_daily): YYYY-MM-DD (UTC date), today, or clear. Use it to un-stick a claim (e.g. set to yesterday so the player can claim today) or to mark today as claimed after a payout dispute.',
          'Set freezes (claims_set_freezes, 0–3): grants or removes Streak Freezes without charging the 500c price.',
          'All three actions are audit-logged with previous → new values. Never hand-edit streak fields in the DB.',
        ],
      },
      { kind: 'h', text: 'Cosmetic Purchase Ledger (Transactions tab → Cosmetics)' },
      {
        kind: 'bullets',
        items: [
          'Read-only view of the Purchase table — every shop skin buy (chips spent), Elite Pass unlock (100,000c), and season-pass claim (cosmetics / chip rewards) is written here automatically by the buy flows.',
          'Filter by player tag or type (Shop Skin / Elite Pass / Pass Cosmetic / Pass Chips). A lifetime per-type breakdown shows row counts and net chips spent vs granted.',
          'Negative amounts (red) = chips spent by the player; positive (green) = chips granted via pass rewards; "—" = cosmetic claim with no chip movement. Use it for dispute checks instead of querying the DB by hand.',
          'Real-money orders are NOT here — Ad-Free Pass Orders + the Ticket Ledger live in this tab (below). This ledger covers chip-denominated purchases only.',
        ],
      },
      { kind: 'h', text: 'Go Ad-Free station (player-facing product spec)' },
      {
        kind: 'bullets',
        items: [
          'Where: Lobby HQ → Go Ad-Free station ("Ad-Free Pass & Tickets"). Two tabs — Ad-Free Passes (the USD matrix below) and Referrals (2,500c to BOTH players once the referred account completes 5 matches).',
          'What a pass does: one-time entitlement that removes every ad for its duration — the player skips the pre-join ad gate entirely (free players watch 1 ad per 10-minute join window, JOIN_AD_WINDOW_MS). Ads exist ONLY at the join gate, never mid-game.',
          'Virtual Tickets: each pass bundles tickets upfront (never expire). 1 ticket = 1 completely free entry — no Arena Entry, no ad — to Jade Corridor (tier-8, 1,000c Arena Entry arena), redeemed via Join with Ticket on the arena join screen. A ticket is effectively a 1,000c value grant — support ± adjustments are ledgered.',
          'Stacking rule: a purchase while a pass is active EXTENDS the current expiry (max(now, expiry) + duration) — days never overlap or waste. Tickets are credited in the same transaction with a pass_grant TicketLedger row. Passes/tickets survive the January 1 wallet reset (only banked chips reset).',
          'Purchases are final & non-refundable (PASS_LEGAL_TEXT shown at checkout; forfeited on account closure or cheating ban). Buying happens ONLY in the mobile app via Google Play / App Store IAP. Receipts are verified server-side (POST /api/store/verify-pass) and credited idempotently — a replayed store token re-resolves to the original PassOrder and grants nothing twice.',
        ],
      },
      { kind: 'plans' },
      {
        kind: 'info',
        text: 'Rendered live from src/lib/pass-catalog.ts (PASS_PLANS) — the player Rules ("Ad-Free Pass & Tickets" standalone section) mirror this matrix in words.',
      },
      { kind: 'h', text: 'Pass Orders & Ticket Ledger (Transactions tab)' },
      {
        kind: 'bullets',
        items: [
          'Two read-only views of the global Ad-Free monetization tables, newest first, 50/page. Pass Orders lists every Time Pass credit — real Google Play / App Store purchases and admin grants (store badge shows admin). Ticket Ledger lists every ± ticket movement with its reason (purchase bundle, match redemption, admin grant/revoke).',
          'Pass Orders filters: store (play / appstore / admin), SKU (pass-5d → pass-1y), and player tag. Each row shows the SKU + duration, USD price, tickets granted upfront, and the resulting ad-free expiry countdown.',
          "Purchase-dispute flow: find the order here → verify the credited duration + tickets match the receipt → fix with the player's Pass & Tickets card (Player detail), which is audit-logged.",
        ],
      },
      { kind: 'h', text: 'Force Wallet Reset (Transactions tab — DANGEROUS)' },
      {
        kind: 'bullets',
        items: [
          "The red Force wallet reset card zeroes EVERY player's bankedChips immediately — the same effect as the January 1 New Year reset (stats, level, cosmetics, Ad-Free passes and tickets are kept). Use only for an emergency mid-season economy restart, not for individual refunds (use Chip Adjustment for that).",
          'Double-gated: the button stays disabled unless the server is started with ADMIN_FORCE_WALLET_RESET=1, and clicking it opens a confirm step before force_wallet_reset fires. The Transactions tab also shows the scheduled-reset status (RESET DUE on next authenticated request / flag off). The action is audit-logged (force_wallet_reset) with the number of players reset.',
        ],
      },
      { kind: 'h', text: 'Important Economy Rules' },
      {
        kind: 'bullets',
        items: [
          'All economy operations are server-authoritative. The client sends an intent; the server validates, computes, and commits in a database transaction.',
          'Cosmetic purchases do NOT count as losses. They are tracked separately and do not affect totalLost.',
          "Gifts received DO increment totalEarned. The receiver's totalEarned is increased by the gift amount.",
        ],
      },
      {
        kind: 'note',
        text: 'Never modify economy values directly in the database — always use the admin API endpoints to ensure transactional integrity and audit trails.',
      },
    ],
  },
  {
    id: 'clan-governance',
    title: 'Clan Governance',
    blocks: [
      { kind: 'h', text: 'Viewing Clans' },
      {
        kind: 'bullets',
        items: [
          'The Clans tab lists all clans with member counts, levels, XP progress, and treasury balances.',
          'Click a clan to see its detail panel — includes emblem, description, stats, and creation date.',
        ],
      },
      { kind: 'h', text: 'Clan Treasury Operations' },
      {
        kind: 'bullets',
        items: [
          'Deposit — Members move chips from personal bank to treasury. Quick-deposit buttons (10%, 25%, 50%, MAX). Max 1,000,000c per transaction.',
          'Withdraw — Members can withdraw up to what they personally deposited. Leaving the clan forfeits unwithdrawn deposits.',
          'Payout — Leader/Co-Leader distributes treasury chips to any member. Uses the same amount input, then clicks the payout icon on the member row.',
          'Clan Shop — Leader spends treasury on perks: Member Expansion (+5 slots, 15,000c), XP Windfall (Level×500 XP, 8,000c), War Shield (7-day peace mode, 5,000c).',
        ],
      },
      { kind: 'h', text: 'Clan Wars' },
      {
        kind: 'bullets',
        items: [
          "No separate arenas. Members play normal matches — kills automatically count toward their clan's war score.",
          'Leader declares war with a wager (min 1,000c). Both treasuries deducted immediately (escrow). Total pot = wager × 2.',
          'First clan to 50 kills wins the pot. War ends automatically.',
          'Protections: one active war per clan, War Shield blocks declarations (7 days), both clans must have sufficient treasury.',
        ],
      },
      { kind: 'h', text: 'Clan Roles & Hierarchy' },
      {
        kind: 'bullets',
        items: [
          'Leader — one per clan. Full control over clan settings, promotions, and member management.',
          'Co-Leader — maximum 2 per clan. Can manage members but cannot demote the leader.',
          'Member — standard membership. Can deposit chips and participate in clan activities.',
        ],
      },
      { kind: 'h', text: 'Admin Clan Actions (Clans tab / POST /api/admin/clans)' },
      {
        kind: 'bullets',
        items: [
          "Disband — force-dissolves a clan. Active wars are cancelled first with escrowed wagers refunded: the opponent clan gets its treasury share back, this clan's share goes to its Leader. Audit-logged (clan_disband).",
          'Edit / stat fixes — rename or edit clan fields, and set setLevel, setXp, setChips (treasury), setTotalDep (total deposits) directly. All audit-logged with previous → new values.',
          'Members management — list members, Kick (remove a specific member), and Promote (change a member\'s clan role). Use for leaderless/abandoned clans and member disputes.',
          'Every action goes through POST /api/admin/clans from the admin Clans tab (Edit modal, Disband confirm, Kick / Promote buttons) — never hand-edit clan tables in the DB.',
        ],
      },
    ],
  },
  {
    id: 'championships',
    title: 'Championships',
    blocks: [
      { kind: 'h', text: 'Annual Tournament System' },
      {
        kind: 'bullets',
        items: [
          'Championships run on an annual cycle — one tournament per year.',
          "Players register for the current year's championship through the in-game UI.",
          'Rankings are based on accumulated chip totals during the tournament period.',
        ],
      },
      { kind: 'h', text: 'Finalization (Jan 1 close) — AUTOMATIC since the Jan-1 automation fix' },
      {
        kind: 'bullets',
        items: [
          'No admin action needed. On Jan 1 (IST) the first authenticated request triggers the automatic year-close: it ranks the finished year from PRE-reset chips, writes a permanent final-standings snapshot (GameConfig key championship_final_standings_<year>), zeroes every wallet, pays the top-100 prizes into the fresh wallets, inducts the Hall of Fame, and writes the archive — all in ONE protected transaction (CAS marker: wallet_reset_year).',
          'Wrong winners are impossible now: standings always come from year-end (pre-reset) chips, and prizes are always paid AFTER the reset, so winners start the new year holding exactly their prize chips.',
          'If an admin already ran the manual finalize BEFORE the flip, the automatic close does not pay twice — it re-credits the prize chips that the reset zeroed, so winners still keep their prizes.',
          'Manual fallback (old years / emergencies): POST /api/admin/championship/finalize with body { "year": 2025 } (defaults to the last completed IST calendar year; admin session required). Same ranking, same snapshot, same idempotency.',
          'Idempotency: once the archive row says payoutsProcessed, both the automatic close and the manual route refuse a second payout — prizes can never be paid twice. Finalizing the current (unfinished) calendar year requires { "force": true } (testing only).',
          'The Force wallet reset button zeroes wallets WITHOUT crowning/paying the championship — do not use it as a year-close (the Jan 1 automatic close is the safe path).',
          'Banned players are excluded automatically (same filter as the standings API), so banned accounts can never occupy a prize spot.',
          'Manual fallback (e.g. correcting a single player): POST /api/admin/modify-chips for prizes and POST /api/hof/induct with { inductionType: "championship", championshipYear, championshipRank } for induction — both are audit-logged.',
        ],
      },
      { kind: 'h', text: 'Hall of Fame' },
      {
        kind: 'bullets',
        items: [
          'Top performers are permanently enshrined. The Top 100 players by chip count are inducted into the Hall of Fame upon finalization.',
          'Hall of Fame entries are permanent records displayed in the championships UI and archived years remain viewable in the player-facing Past Championship Archives section.',
        ],
      },
    ],
  },
  {
    id: 'configuration',
    title: 'Configuration',
    blocks: [
      { kind: 'h', text: 'Game Configuration' },
      {
        kind: 'bullets',
        items: [
          'On the web, game config is managed at the /admin route (separate page, not a tab). On native it lives in the Config tab of this panel.',
          'The configuration editor provides a full form for all tunable game parameters (GET/PUT /api/admin/config + POST /api/admin/config/seed for defaults).',
        ],
      },
      { kind: 'h', text: 'Configuration Categories' },
      {
        kind: 'table',
        rows: [
          ['Snake Physics', 'Speed, acceleration, deceleration, turn rate'],
          ['Growth', 'Length per food, max length, growth rate'],
          ['Boost', 'Boost speed multiplier, boost drain rate, cooldown'],
          ['Collision', 'Self-collision, wall collision, head-on rules'],
          ['Food', 'Spawn rate, food types, nutritional value'],
          ['Extraction', 'Extraction zone timing, chip conversion rate'],
          ['Spawning', 'Safe spawn duration, spawn location logic'],
          ['Map', 'Arena size, boundary type, grid visibility'],
          ['Bots', 'Bot count, difficulty, behavior patterns'],
          ['Economy', 'Daily claim amounts, match Arena Entry, rewards'],
        ],
      },
      { kind: 'h', text: 'Applying Changes' },
      {
        kind: 'bullets',
        items: [
          'Configuration changes take effect immediately upon saving.',
          'A Reset to Defaults action is available to restore all values to their shipped defaults (POST /api/admin/config/seed).',
        ],
      },
      {
        kind: 'note',
        text: 'Always test configuration changes in a practice arena first. Changing physics or economy values without testing can severely impact player experience. Document all changes with timestamps.',
      },
    ],
  },
  {
    id: 'security-protocols',
    title: 'Security Protocols',
    blocks: [
      { kind: 'h', text: 'Authentication' },
      {
        kind: 'bullets',
        items: [
          'JWTs are stored in httpOnly cookies — invisible to client-side JavaScript.',
          'Token expiry: 30 days. Refresh happens automatically on API calls.',
          'Each player has a tokenVersion — incrementing it invalidates all existing tokens for that user.',
        ],
      },
      { kind: 'h', text: 'Server-to-Server Auth' },
      {
        kind: 'bullets',
        items: [
          'The game server communicates with the web server using INTERNAL_SECRET — an environment variable shared between services.',
          'This secret is used for server-to-server API calls only and is never exposed to the client.',
        ],
      },
      { kind: 'h', text: 'Access Code Removal' },
      {
        kind: 'info',
        text: 'Hardcoded access codes have been removed. Authentication now relies solely on the JWT + role system. No backdoor access codes exist.',
      },
      { kind: 'h', text: 'Race Condition Fixes' },
      {
        kind: 'bullets',
        items: [
          'Video reward — cooldown check and chip grant are now atomic within a database transaction.',
          'Promo code redemption — idempotency key prevents double-redemption even under concurrent requests.',
          'Clip upvote — unique constraint on (playerId, clipId) prevents duplicate votes at the database level.',
        ],
      },
      { kind: 'h', text: 'Rate Limiting' },
      {
        kind: 'bullets',
        items: [
          'Auth endpoints (login, register, guest, send-verification) are rate-limited, and game endpoints are covered too via playerActionLimit() — hourly/daily claims, promo, store verify (+ verify-pass), clips submit, clan deposit/withdraw/transfer, war declare, and the ads session endpoints (sliding windows per player/action).',
          'Implementation: in-memory sliding window counter. Resets on server restart.',
          'Known gap: forgot-password has no rate limiter yet — it requires the account email plus the 6-digit Security PIN, but add an edge/proxy-level limit if abuse is observed.',
        ],
      },
    ],
  },
  {
    id: 'incident-response',
    title: 'Incident Response',
    blocks: [
      { kind: 'h', text: 'Chip Exploit Response' },
      {
        kind: 'num',
        items: [
          'Identify — Check the Players tab for abnormal chip balances. Cross-reference with match history to spot discrepancies.',
          'Remove excess — Use the chip adjustment tool to remove the illegally gained chips. Clamp to 0 if necessary.',
          'Ban if intentional — If the exploit was deliberately abused, ban the player permanently. Document the evidence.',
        ],
      },
      { kind: 'h', text: 'Server Issues' },
      {
        kind: 'bullets',
        items: [
          'Check dev.log for error messages and stack traces.',
          'If the game server is unresponsive, restart it. The game server auto-restarts on file changes when running in dev mode.',
          'Check database connectivity — Prisma client errors usually indicate a SQLite lock or corruption.',
        ],
      },
      { kind: 'h', text: 'Data Breach Response' },
      {
        kind: 'bullets',
        items: [
          'Immediately rotate JWT_SECRET in the environment variables.',
          'Increment tokenVersion on all players to force re-authentication.',
          'This can be done via a bulk Prisma update: db.player.updateMany({ data: { tokenVersion: { increment: 1 } } }).',
          'Review server logs for suspicious access patterns post-rotation.',
        ],
      },
      {
        kind: 'note',
        text: 'In any incident, document the timeline, actions taken, and root cause. Store incident reports in a secure location for post-mortem analysis.',
      },
    ],
  },
  {
    id: 'monitoring',
    title: 'Monitoring & Analytics',
    blocks: [
      { kind: 'h', text: 'Live Monitoring & Analytics' },
      {
        kind: 'bullets',
        items: [
          'The admin panel has 11 monitoring/analytics tabs (in addition to Clips, Players, Clans, Transactions, and Audit). All analytics tabs auto-refresh every 15 seconds.',
        ],
      },
      { kind: 'h', text: 'Monitor (Live Infrastructure)' },
      {
        kind: 'bullets',
        items: [
          'Web Server — status, uptime, RSS memory, API response time.',
          'Game Server — status, active arena count, total players, tick rate (60Hz).',
          'Database — status, total players, pending match results, matches today.',
          'Regional Servers — all 8 regions probed (APAC, SA, MEA, NA, SA_AM, EU, CIS, OC) with online/offline badges.',
          'Active Arena Instances — scrollable list of live arenas with player-fill bars.',
          'Player Activity — new players (24h), extractions (24h), deaths (24h), active arena ratio.',
        ],
      },
      { kind: 'h', text: 'Revenue (Financial Dashboard)' },
      {
        kind: 'bullets',
        items: [
          'IAP Revenue — Time Pass sales (today/week/month/all-time), converted to USD.',
          'Ad Revenue — estimated from ad views × CPM (default $3/1000 views, per-platform overrides via AD_CPM_* env vars).',
          'Ad Revenue by Platform — split rows for Android / iOS (AdMob) vs Desktop Web (AdSense), plus a Mobile-vs-Desktop total.',
          'Infrastructure Cost — hardcoded monthly VPS cost ($20/mo).',
          'Profit/Loss — monthly revenue minus infra cost.',
          'ARPU — average revenue per user (all-time). ARPDAU — average revenue per daily active user (today).',
        ],
      },
      { kind: 'h', text: 'Players (Analytics)' },
      {
        kind: 'bullets',
        items: [
          'DAU — unique players who played a match today. MAU — unique players who played in the last 30 days.',
          'New Today / New This Week — new registrations in the last 24h / 7 days.',
          'Churned — players inactive for 7+ days.',
          'Stickiness — DAU/MAU ratio (higher = more engaged).',
          'Geographic Distribution — top 10 countries by player count.',
        ],
      },
      { kind: 'h', text: 'Economy (Chip Health)' },
      {
        kind: 'bullets',
        items: [
          'Chips in Circulation — total banked chips across all players.',
          'Faucet (24h) — chips created today from: hourly claims, ad rewards (50/ad), match extractions.',
          'Sink (24h) — chips destroyed today from: match deaths (Arena Entry losses).',
          'Net Inflation/Deflation — faucet minus sink. Positive = inflation risk.',
        ],
      },
      { kind: 'h', text: 'Pass (Season Pass Analytics)' },
      {
        kind: 'bullets',
        items: [
          'Elite Pass Holders — count of players who purchased the elite track.',
          'Tier Claim Distribution — how many players claimed each of the 40 pass tier rewards, shown as progress bars.',
        ],
      },
      { kind: 'h', text: 'Ads (Ad Performance)' },
      {
        kind: 'bullets',
        items: [
          'Views — ad views today/week/month/all-time.',
          'Completion Rate — % of ad sessions where the player earned the reward.',
          'Est. Revenue — views × per-platform CPM / 1000 (blended across surfaces).',
          'Views by Platform — Android / iOS / Desktop Web bars with per-surface completion rate and revenue.',
        ],
      },
      { kind: 'h', text: 'Cheat Log (Cheat Detection)' },
      {
        kind: 'bullets',
        items: [
          'Banned Players — count of currently banned accounts.',
          'Banned List — top 20 banned players with userTag, name, email.',
          'Anti-Cheat Status — shows "Active" (server-side: speed hack, teleport, score acceleration detection). The game server auto-kicks players with 10+ anti-cheat violations.',
        ],
      },
      { kind: 'h', text: 'Championship (Annual Championship Tracking)' },
      {
        kind: 'bullets',
        items: [
          "Registrations — count of players registered for the current year's championship.",
          'Days Remaining — days until December 31 (championship deadline).',
        ],
      },
      { kind: 'h', text: 'Clan Stats (Clan Analytics)' },
      {
        kind: 'bullets',
        items: [
          'Total Clans — count of all clans.',
          "Active Wars — count of clan wars with status='active'. Completed Wars — status='completed'.",
          "Total Escrow — sum of all players' clanDeposited chips (held in clan war wagers).",
        ],
      },
      { kind: 'h', text: 'Arenas (Arena Utilization)' },
      {
        kind: 'bullets',
        items: [
          'Popular Arenas — top 10 arenas by match count in the last 7 days (arena ID, match count, average duration in seconds).',
          'Total Tiers — total arena tiers available (30).',
        ],
      },
      { kind: 'h', text: 'Errors (System Health)' },
      {
        kind: 'bullets',
        items: [
          'Web Server / Game Server — online/offline status (game server probed at :3001/health).',
          'Links to detailed monitoring: Monitor tab, Sentry (if SENTRY_DSN set), /api/health (DB table check).',
        ],
      },
      { kind: 'h', text: 'Moderation (Content Moderation Queue)' },
      {
        kind: 'bullets',
        items: [
          'Pending Clips — count of clips awaiting admin review. Featured Clips — count of clips currently featured.',
          'Banned Players — count of banned accounts (see Cheat Log tab for the list).',
          'If pending clips exist, a warning directs you to the Clips tab.',
        ],
      },
    ],
  },
];

function GuideBlockView({ block }: { block: GuideBlock }) {
  if (block.kind === 'h') {
    return <Text style={styles.guideH}>{block.text}</Text>;
  }
  if (block.kind === 'bullets') {
    return (
      <View style={{ gap: 4 }}>
        {block.items.map((it, i) => (
          <Text key={i} style={styles.guideText}>
            • {it}
          </Text>
        ))}
      </View>
    );
  }
  if (block.kind === 'num') {
    return (
      <View style={{ gap: 6 }}>
        {block.items.map((it, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
            <View style={styles.numBadge}>
              <Text style={styles.numBadgeText}>{i + 1}</Text>
            </View>
            <Text style={[styles.guideText, { flex: 1 }]}>{it}</Text>
          </View>
        ))}
      </View>
    );
  }
  if (block.kind === 'table') {
    return (
      <View style={styles.guideBox}>
        {block.rows.map(([label, value, note], i) => (
          <View key={i} style={{ gap: 1 }}>
            <Text style={styles.guideText}>
              <Text style={{ fontWeight: '800', color: theme.goldBright }}>{label}</Text>
              {' — '}
              {value}
            </Text>
            {note ? <Text style={styles.guideDim}>{`↳ ${note}`}</Text> : null}
          </View>
        ))}
      </View>
    );
  }
  if (block.kind === 'plans') {
    return (
      <View style={styles.guideBox}>
        <Row
          left={<MicroLabel>SKU</MicroLabel>}
          right={
            <View style={{ flexDirection: 'row', gap: 14 }}>
              <MicroLabel>Ad-Free</MicroLabel>
              <MicroLabel>USD</MicroLabel>
              <MicroLabel>Tickets</MicroLabel>
            </View>
          }
        />
        {PASS_PLANS.map((p) => (
          <Row
            key={p.id}
            left={<Text style={styles.monVal}>{p.id}</Text>}
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Text style={styles.guideDim}>{`${p.label} (${p.durationDays}d)`}</Text>
                <Text style={[styles.monVal, { color: theme.success }]}>{formatUsd(p.priceUsd)}</Text>
                <Text style={[styles.monVal, { color: theme.goldBright }]}>{`+${p.tickets}`}</Text>
              </View>
            }
          />
        ))}
      </View>
    );
  }
  if (block.kind === 'note') {
    return (
      <View style={[styles.guideBox, { borderColor: withAlpha(theme.warning, 0x40) }]}>
        <Text style={styles.guideText}>{`⚠ ${block.text}`}</Text>
      </View>
    );
  }
  return (
    <View style={[styles.guideBox, { borderColor: withAlpha(theme.info, 0x40) }]}>
      <Text style={styles.guideDim}>{block.text}</Text>
    </View>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// Panel
// ═════════════════════════════════════════════════════════════════════════════

// STN-14: spec mounts <AdminPanel onToast={toastFn} /> — optional so the
// current <AdminPanel /> call site keeps compiling until onToast is wired.
export function AdminPanel({ onToast }: { onToast?: (message: string) => void }) {
  const { player, refresh } = useAuth();
  const isAdmin = player?.role === 'admin';

  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  // Overview (dashboard payload) — shared by the 11 analytics tabs.
  const [dash, setDash] = useState<Record<string, unknown> | null>(null);
  const [monitor, setMonitor] = useState<Record<string, unknown> | null>(null);
  const [lastMonitor, setLastMonitor] = useState(0);

  // ── PLAYERS state ──
  const [players, setPlayers] = useState<AdminPlayer[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [showBannedOnly, setShowBannedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [chipAmount, setChipAmount] = useState('10000');
  const [actionBusy, setActionBusy] = useState(false);

  // Player Inspector (PLAYER DOSSIER) — opened by tapping a player row.
  const [inspectTag, setInspectTag] = useState<string | null>(null);

  // ── CLIPS state (web clips-tab.tsx) ──
  const [clipTab, setClipTab] = useState<ClipStatusTab>('pending');
  const [clips, setClips] = useState<AdminClip[]>([]);
  const [clipCounts, setClipCounts] = useState({ pending: 0, approved: 0, rejected: 0 });
  const [clipPage, setClipPage] = useState(1);
  const [clipPageSize, setClipPageSize] = useState(25);
  const [clipTotal, setClipTotal] = useState(0);
  const [clipLoading, setClipLoading] = useState(false);
  const [clipErr, setClipErr] = useState<string | null>(null);
  const [clipActing, setClipActing] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);

  // ── CLANS state (web clans-tab.tsx) ──
  const [clansSearchInput, setClansSearchInput] = useState('');
  const [clansSearchTerm, setClansSearchTerm] = useState('');
  const [clans, setClans] = useState<AdminClan[]>([]);
  const [clansTotal, setClansTotal] = useState(0);
  const [clansPage, setClansPage] = useState(1);
  const [clansPageSize, setClansPageSize] = useState(25);
  const [clansLoading, setClansLoading] = useState(false);
  const [clansErr, setClansErr] = useState<string | null>(null);
  const [clansTick, setClansTick] = useState(0);
  const [selectedClanTag, setSelectedClanTag] = useState<string | null>(null);
  const [clanMembers, setClanMembers] = useState<ClanMember[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [clanBusy, setClanBusy] = useState(false);
  const [showClanEdit, setShowClanEdit] = useState(false);
  const [showClanStats, setShowClanStats] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editEmblem, setEditEmblem] = useState('');
  const [statLevel, setStatLevel] = useState('');
  const [statXp, setStatXp] = useState('');
  const [statChips, setStatChips] = useState('');
  const [statTotalDep, setStatTotalDep] = useState('');

  // ── ECONOMY (Transactions) state (web economy-tab.tsx + pass-tickets.tsx) ──
  const [econStatus, setEconStatus] = useState<Record<string, unknown> | null>(null);
  const [econView, setEconView] = useState<'orders' | 'ledger' | 'cosmetics' | 'player'>('orders');
  const [econUser, setEconUser] = useState('');
  const [econStore, setEconStore] = useState('');
  const [econSku, setEconSku] = useState('');
  const [econReason, setEconReason] = useState('');
  const [econType, setEconType] = useState('');
  const [econOffset, setEconOffset] = useState(0);
  const [econPageSize, setEconPageSize] = useState(50);
  const [econOrders, setEconOrders] = useState<Array<Record<string, unknown>>>([]);
  const [econLedger, setEconLedger] = useState<Array<Record<string, unknown>>>([]);
  const [econCosmetics, setEconCosmetics] = useState<Array<Record<string, unknown>>>([]);
  const [econByType, setEconByType] = useState<Array<Record<string, unknown>>>([]);
  const [econTotal, setEconTotal] = useState(0);
  const [econLoading, setEconLoading] = useState(false);
  const [econBusy, setEconBusy] = useState(false);
  const [dossierTag, setDossierTag] = useState('');
  const [dossier, setDossier] = useState<Record<string, unknown> | null>(null);
  const [dossierBusy, setDossierBusy] = useState(false);
  const [grantSku, setGrantSku] = useState('');
  const [ticketDelta, setTicketDelta] = useState('');
  const [cyberXp, setCyberXp] = useState('');
  const [unclaimTrack, setUnclaimTrack] = useState<'free' | 'elite'>('free');
  const [unclaimTier, setUnclaimTier] = useState('1');
  const [claimsStreak, setClaimsStreak] = useState('');
  const [claimsDate, setClaimsDate] = useState('');
  const [claimsFreezes, setClaimsFreezes] = useState('');

  // ── AUDIT state (web audit-tab.tsx) ──
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditOffset, setAuditOffset] = useState(0);
  const [auditPageSize, setAuditPageSize] = useState(50);
  const [auditAction, setAuditAction] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditErr, setAuditErr] = useState<string | null>(null);

  // ── CONFIG state (web app/admin/page.tsx) ──
  const [configItems, setConfigItems] = useState<ConfigItem[]>([]);
  const [configOriginal, setConfigOriginal] = useState<Record<string, unknown>>({});
  const [configText, setConfigText] = useState('');
  const [configLoading, setConfigLoading] = useState(false);
  const [configBusy, setConfigBusy] = useState(false);

  // GUIDE — collapsible section state (first section open, web default)
  const [guideOpen, setGuideOpen] = useState<Set<string>>(() => new Set(['access-auth']));

  // ── Shared action feedback + generic confirm ──
  const [actionOk, setActionOk] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [confirmAsk, setConfirmAsk] = useState<ConfirmAsk | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);

  const aliveRef = useRef(true);
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const isMonitorTab = tab === 'monitor';
  const isAnalytics = ANALYTICS_TABS.includes(tab);

  const clearFeedback = () => {
    setActionOk(null);
    setActionErr(null);
  };

  // ── Analytics dashboard: initial fetch + 30s auto-poll (web useDashboard) ──
  useEffect(() => {
    if (!isAdmin || !isAnalytics) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const d = await apiJson<unknown>('/api/admin/dashboard');
        if (!cancelled) {
          setDash(isObj(d) ? d : {});
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    const iv = setInterval(() => {
      void (async () => {
        try {
          const d = await apiJson<unknown>('/api/admin/dashboard');
          if (!cancelled && isObj(d)) {
            setDash(d);
            setError(null);
          }
        } catch {
          // silent — next poll will retry (web behavior)
        }
      })();
    }, 30000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [isAdmin, isAnalytics, reloadTick]);

  // ── MONITOR: initial fetch + silent 5s poll (web monitor-tab.tsx) ──
  useEffect(() => {
    if (!isAdmin || !isMonitorTab) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const d = await apiJson<unknown>('/api/admin/monitor');
        if (!cancelled && isObj(d)) {
          setMonitor(d);
          setLastMonitor(Date.now());
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    const iv = setInterval(() => {
      void (async () => {
        try {
          const d = await apiJson<unknown>('/api/admin/monitor');
          if (!cancelled && isObj(d)) {
            setMonitor(d);
            setLastMonitor(Date.now());
            setError(null);
          }
        } catch {
          // silent — next poll will retry
        }
      })();
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [isAdmin, isMonitorTab, reloadTick]);

  // ── PLAYERS fetch (paginated search via /api/admin/search-players) ──
  useEffect(() => {
    if (!isAdmin || tab !== 'players') return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const params = new URLSearchParams({
          q: search.trim(),
          banned: String(showBannedOnly),
          limit: String(pageSize),
          offset: String((page - 1) * pageSize),
        });
        const d = await apiJson<unknown>(`/api/admin/search-players?${params.toString()}`);
        if (!cancelled) {
          setPlayers(objList(d, 'players') as unknown as AdminPlayer[]);
          setTotal(num(isObj(d) ? d['total'] : null, 0));
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, isAdmin, reloadTick, page, pageSize, showBannedOnly, search]);

  // ── CLIPS fetch (GET /api/clips/admin?status=&limit=&offset=) ──
  useEffect(() => {
    if (!isAdmin || tab !== 'clips') return;
    let cancelled = false;
    setClipLoading(true);
    setClipErr(null);
    (async () => {
      try {
        const params = new URLSearchParams({
          status: clipTab,
          limit: String(clipPageSize),
          offset: String((clipPage - 1) * clipPageSize),
        });
        const d = await apiJson<Record<string, unknown>>(`/api/clips/admin?${params.toString()}`);
        if (cancelled) return;
        setClips(objList(d, 'clips') as unknown as AdminClip[]);
        const c = subObj(d, 'counts');
        setClipCounts({
          pending: num(c?.['pending']),
          approved: num(c?.['approved']),
          rejected: num(c?.['rejected']),
        });
        setClipTotal(num(d['total'], 0));
      } catch (e) {
        if (!cancelled) setClipErr((e as Error).message);
      } finally {
        if (!cancelled) setClipLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, isAdmin, clipTab, clipPage, clipPageSize, reloadTick]);

  // Reset to page 1 when the clip status filter changes (web parity).
  useEffect(() => {
    setClipPage(1);
    setSelectedClipId(null);
  }, [clipTab]);

  // ── CLANS: 300ms debounced search (web clans-tab.tsx handleSearchChange) ──
  useEffect(() => {
    if (!isAdmin || tab !== 'clans') return;
    const t = setTimeout(() => {
      setClansSearchTerm(clansSearchInput.trim());
      setClansPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [clansSearchInput, isAdmin, tab]);

  // ── CLANS fetch (GET /api/admin/clans?limit=&offset=&search=) ──
  useEffect(() => {
    if (!isAdmin || tab !== 'clans') return;
    let cancelled = false;
    setClansLoading(true);
    setClansErr(null);
    (async () => {
      try {
        const params = new URLSearchParams({
          limit: String(clansPageSize),
          offset: String((clansPage - 1) * clansPageSize),
        });
        if (clansSearchTerm) params.set('search', clansSearchTerm);
        const d = await apiJson<Record<string, unknown>>(`/api/admin/clans?${params.toString()}`);
        if (cancelled) return;
        // Web: const data: AdminClan[] = json.clans ?? json;
        const rawList: unknown[] = Array.isArray(d['clans'])
          ? (d['clans'] as unknown[])
          : Array.isArray(d)
            ? d
            : [];
        setClans(rawList.filter(isObj) as unknown as AdminClan[]);
        setClansTotal(num(d['total'], 0));
      } catch (e) {
        if (!cancelled) setClansErr((e as Error).message);
      } finally {
        if (!cancelled) setClansLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, isAdmin, clansSearchTerm, clansPage, clansPageSize, clansTick, reloadTick]);

  // ── ECONOMY status (GET /api/admin/economy — plans + wallet reset state) ──
  useEffect(() => {
    if (!isAdmin || tab !== 'economy') return;
    let cancelled = false;
    (async () => {
      try {
        const d = await apiJson<unknown>('/api/admin/economy');
        if (!cancelled && isObj(d)) setEconStatus(d);
      } catch {
        /* transient (web parity) */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, tab, reloadTick]);

  // ── ECONOMY rows (GET /api/admin/economy?view=orders|ledger|cosmetics) ──
  useEffect(() => {
    if (!isAdmin || tab !== 'economy' || econView === 'player') return;
    let cancelled = false;
    setEconLoading(true);
    (async () => {
      try {
        const params = new URLSearchParams({
          view: econView,
          limit: String(econPageSize),
          offset: String(econOffset),
        });
        if (econUser.trim()) params.set('userTag', econUser.trim());
        if (econView === 'orders') {
          if (econStore) params.set('store', econStore);
          if (econSku.trim()) params.set('sku', econSku.trim());
        } else if (econView === 'cosmetics') {
          if (econType) params.set('itemType', econType);
        } else if (econReason) {
          params.set('reason', econReason);
        }
        const d = await apiJson<Record<string, unknown>>(`/api/admin/economy?${params.toString()}`);
        if (cancelled) return;
        if (econView === 'orders') {
          setEconOrders(objList(d, 'orders'));
          setEconTotal(num(d['total'], 0));
        } else if (econView === 'cosmetics') {
          setEconCosmetics(objList(d, 'purchases'));
          setEconByType(subArr(d, 'byType'));
          setEconTotal(num(d['total'], 0));
        } else {
          setEconLedger(objList(d, 'ledger'));
          setEconTotal(num(d['total'], 0));
        }
      } catch {
        if (!cancelled) setActionErr(`Failed to load ${econView}.`);
      } finally {
        if (!cancelled) setEconLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, tab, econView, econOffset, econPageSize, econUser, econStore, econSku, econReason, econType, reloadTick]);

  // ── AUDIT fetch (GET /api/admin/audit-logs?limit=&offset=&action=) ──
  useEffect(() => {
    if (!isAdmin || tab !== 'audit') return;
    let cancelled = false;
    setAuditLoading(true);
    setAuditErr(null);
    (async () => {
      try {
        const params = new URLSearchParams({
          limit: String(auditPageSize),
          offset: String(auditOffset),
        });
        if (auditAction) params.set('action', auditAction);
        const d = await apiJson<Record<string, unknown>>(`/api/admin/audit-logs?${params.toString()}`);
        if (cancelled) return;
        setAuditLogs(objList(d, 'logs') as unknown as AuditEntry[]);
        setAuditTotal(num(d['total'], 0));
      } catch (e) {
        if (!cancelled) {
          setAuditErr('Failed to load audit log.');
          setAuditLogs([]);
        }
      } finally {
        if (!cancelled) setAuditLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, tab, auditOffset, auditPageSize, auditAction, reloadTick]);

  // ── CONFIG fetch (GET /api/admin/config → GameConfigItem[]) ──
  const loadConfig = async () => {
    setConfigLoading(true);
    try {
      const d = await apiJson<unknown>('/api/admin/config');
      const items = (Array.isArray(d) ? d : []).filter(isObj) as unknown as ConfigItem[];
      setConfigItems(items);
      const map: Record<string, unknown> = {};
      for (const it of items) {
        if (typeof it.key === 'string' && it.key.length > 0) map[it.key] = it.value;
      }
      setConfigOriginal(map);
      setConfigText(JSON.stringify(map, null, 2));
    } catch (e) {
      setActionErr(e instanceof ApiError ? e.message : 'Failed to load configuration.');
    } finally {
      setConfigLoading(false);
    }
  };
  useEffect(() => {
    if (!isAdmin || tab !== 'config') return;
    void loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, tab, reloadTick]);

  // Restricted view.
  if (!isAdmin) {
    return <EmptyState title="RESTRICTED" hint="Admin tools are available to operator accounts only." />;
  }

  // ── Generic confirm runner ──
  const ask = (cfg: Omit<ConfirmAsk, 'run'> & { run: () => Promise<void> | void }) => {
    setConfirmText('');
    setConfirmAsk(cfg as ConfirmAsk);
  };

  const runConfirm = async () => {
    if (!confirmAsk) return;
    setConfirmBusy(true);
    setActionErr(null);
    try {
      await confirmAsk.run();
    } catch (e) {
      setActionErr((e as Error).message || 'Action failed.');
    } finally {
      if (aliveRef.current) {
        setConfirmBusy(false);
        setConfirmAsk(null);
        setConfirmText('');
      }
    }
  };

  // ── PLAYERS actions — byte-exact web bodies ({ userTag, amount } / { userTag, banned }) ──
  const runPlayerAction = async (kind: 'chips' | 'remove' | 'ban', p: AdminPlayer) => {
    const tag = typeof p.userTag === 'string' ? p.userTag : '';
    if (!tag) {
      setActionErr('Player has no userTag — action aborted.');
      setPending(null);
      return;
    }
    // Web players-tab.tsx: const amount = Math.abs(Number(chipAmount)); — no clamp.
    const amount = Math.abs(Number(chipAmount));
    if (kind === 'chips' && (!Number.isFinite(amount) || amount === 0)) {
      setActionErr('Amount must be a positive number.');
      return;
    }
    if (kind === 'remove' && (!Number.isFinite(amount) || amount === 0)) {
      setActionErr('Amount must be a positive number.');
      return;
    }
    setActionBusy(true);
    setActionErr(null);
    setActionOk(null);
    playSfx('click');
    try {
      if (kind === 'chips') {
        await apiJson('/api/admin/modify-chips', {
          method: 'POST',
          body: JSON.stringify({ userTag: tag, amount }),
        });
        haptic('cash');
        playSfx('cash');
        setActionOk(`Added ${formatChipsShort(amount)} chips for ${tag}.`);
        void refresh();
      } else if (kind === 'remove') {
        await apiJson('/api/admin/modify-chips', {
          method: 'POST',
          body: JSON.stringify({ userTag: tag, amount: -amount }),
        });
        haptic('cash');
        playSfx('cash');
        setActionOk(`Removed ${formatChipsShort(amount)} chips for ${tag}.`);
        void refresh();
      } else {
        const banned = p.banned !== true;
        await apiJson('/api/admin/ban', {
          method: 'POST',
          body: JSON.stringify({ userTag: tag, banned }),
        });
        haptic('tickOn');
        setActionOk(`${str(p.name, tag)} has been ${banned ? 'banned' : 'unbanned'}.`);
      }
      setPending(null);
      setReloadTick((t) => t + 1);
    } catch (e) {
      if (aliveRef.current) {
        setActionErr((e as Error).message || (kind === 'ban' ? 'Action failed' : 'Failed to modify chips.'));
      }
    } finally {
      if (aliveRef.current) setActionBusy(false);
    }
  };

  // ── CLIPS actions (POST/PUT /api/clips/admin — web bodies verbatim) ──
  const toggleGuide = (id: string) => {
    haptic('tickOn');
    playSfx('click');
    setGuideOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleClipAction = async (clipId: string, action: 'approve' | 'reject' | 'feature' | 'unfeature') => {
    setClipActing(clipId);
    setActionErr(null);
    try {
      await apiJson('/api/clips/admin', {
        method: 'POST',
        body: JSON.stringify({ clipId, action }),
      });
      if (action === 'feature' || action === 'unfeature') {
        const isFeatured = action === 'feature';
        setClips((prev) => prev.map((c) => (c.id === clipId ? { ...c, featured: isFeatured } : c)));
        setActionOk(isFeatured ? '⭐ Clip featured!' : 'Clip unfeatured.');
      } else {
        setClips((prev) =>
          prev.map((c) =>
            c.id === clipId
              ? { ...c, status: action === 'approve' ? 'approved' : 'rejected', reviewedAt: new Date().toISOString() }
              : c,
          ),
        );
        setClipCounts((prev) =>
          action === 'approve'
            ? { ...prev, pending: Math.max(0, prev.pending - 1), approved: prev.approved + 1 }
            : { ...prev, rejected: prev.rejected + 1 },
        );
        setActionOk(action === 'approve' ? '✅ Clip approved.' : '❌ Clip rejected.');
        if (selectedClipId === clipId) setSelectedClipId(null);
      }
      setReloadTick((t) => t + 1);
    } catch (e) {
      setActionErr(e instanceof ApiError ? e.message || 'Action failed.' : 'Action failed.');
    } finally {
      setClipActing(null);
    }
  };

  // Bulk: PUT { clipIds, action } — all pending clips in the current list.
  const handleBulkClipAction = async (action: 'approve' | 'reject') => {
    const ids = clips.filter((c) => c.status === 'pending').map((c) => (typeof c.id === 'string' ? c.id : '')).filter(Boolean);
    if (ids.length === 0) return;
    setClipActing('bulk');
    setActionErr(null);
    try {
      await apiJson('/api/clips/admin', {
        method: 'PUT',
        body: JSON.stringify({ clipIds: ids, action }),
      });
      setActionOk(`${action === 'approve' ? 'Approved' : 'Rejected'} ${ids.length} clips.`);
      setReloadTick((t) => t + 1);
    } catch (e) {
      setActionErr(e instanceof ApiError ? e.message || 'Bulk action failed.' : 'Bulk action failed.');
    } finally {
      setClipActing(null);
    }
  };

  // ── CLANS actions (POST /api/admin/clans — web bodies verbatim) ──
  const clanAction = async (action: string, body: Record<string, unknown>): Promise<boolean> => {
    setClanBusy(true);
    setActionErr(null);
    try {
      const d = await apiJson<{ ok?: boolean; message?: string; error?: string }>('/api/admin/clans', {
        method: 'POST',
        body: JSON.stringify({ action, ...body }),
      });
      setActionOk(d?.message || 'Done.');
      return true;
    } catch (e) {
      setActionErr(e instanceof ApiError ? e.message || 'Action failed' : 'Action failed');
      return false;
    } finally {
      setClanBusy(false);
    }
  };

  const fetchClanMembers = async (tag: string) => {
    setMembersLoading(true);
    try {
      const d = await apiJson<Record<string, unknown>>('/api/admin/clans', {
        method: 'POST',
        body: JSON.stringify({ action: 'members', tag }),
      });
      setClanMembers(objList(d, 'members') as unknown as ClanMember[]);
    } catch {
      setClanMembers([]);
    } finally {
      setMembersLoading(false);
    }
  };

  const openClanDetail = (clan: AdminClan) => {
    setSelectedClanTag(typeof clan.tag === 'string' ? clan.tag : null);
    setShowMembers(false);
    setShowClanEdit(false);
    setShowClanStats(false);
    setClanMembers([]);
    // Pre-fill edit fields (web openClanDetail parity)
    setEditName(str(clan.name, ''));
    setEditDesc(str(clan.description, ''));
    setEditEmblem(str(clan.emblem, ''));
    setStatLevel(String(num(clan.level, 1)));
    setStatXp(String(num(clan.xp, 0)));
    setStatChips(String(num(clan.bankedChips, 0)));
    setStatTotalDep(String(num(clan.totalDeposited, 0)));
  };

  const selectedClan = clans.find((c) => c.tag === selectedClanTag) ?? null;

  const handleClanEditSave = async () => {
    if (!selectedClanTag) return;
    // Web handleEdit body shape: { tag } + name if >= 3 chars + description always + emblem if set.
    const body: Record<string, unknown> = { tag: selectedClanTag };
    if (editName.trim().length >= 3) body['name'] = editName.trim();
    body['description'] = editDesc;
    if (editEmblem) body['emblem'] = editEmblem;
    const ok = await clanAction('edit', body);
    if (ok) {
      setShowClanEdit(false);
      setReloadTick((t) => t + 1);
    }
  };

  const handleClanStatSave = async () => {
    if (!selectedClanTag) return;
    let ok = true;
    // Web handleStatSave: sequential setLevel → setXp → setChips → setTotalDep for non-empty fields.
    if (statLevel) ok = (await clanAction('setLevel', { tag: selectedClanTag, level: parseInt(statLevel, 10) || 0 })) && ok;
    if (statXp) ok = (await clanAction('setXp', { tag: selectedClanTag, xp: parseInt(statXp, 10) || 0 })) && ok;
    if (statChips) ok = (await clanAction('setChips', { tag: selectedClanTag, bankedChips: parseInt(statChips, 10) || 0 })) && ok;
    if (statTotalDep) ok = (await clanAction('setTotalDep', { tag: selectedClanTag, totalDeposited: parseInt(statTotalDep, 10) || 0 })) && ok;
    if (ok) {
      setShowClanStats(false);
      setReloadTick((t) => t + 1);
    }
  };

  const handleClanKick = async (targetTag: string) => {
    if (!selectedClanTag) return;
    const ok = await clanAction('kick', { tag: selectedClanTag, targetTag });
    if (ok) {
      void fetchClanMembers(selectedClanTag);
      setReloadTick((t) => t + 1);
    }
  };

  const handleClanPromote = async (targetTag: string, newRank: string) => {
    if (!selectedClanTag) return;
    const ok = await clanAction('promote', { tag: selectedClanTag, targetTag, rank: newRank });
    if (ok) void fetchClanMembers(selectedClanTag);
  };

  const handleClanDisband = async () => {
    if (!selectedClanTag) return;
    const ok = await clanAction('disband', { tag: selectedClanTag });
    if (ok) {
      setSelectedClanTag(null);
      setShowMembers(false);
      setClanMembers([]);
      setReloadTick((t) => t + 1);
    }
  };

  // ── ECONOMY actions (POST /api/admin/economy — web bodies verbatim) ──
  const econAction = async (
    body: Record<string, unknown>,
    okMsg: string,
  ): Promise<boolean> => {
    setEconBusy(true);
    setActionErr(null);
    try {
      const d = await apiJson<{ ok?: boolean; note?: string; playersReset?: number; error?: string }>(
        '/api/admin/economy',
        { method: 'POST', body: JSON.stringify(body) },
      );
      if (d?.ok) {
        haptic('tickOn');
        setActionOk(d.note || okMsg);
        return true;
      }
      setActionErr(d?.error || 'Action failed.');
      return false;
    } catch (e) {
      setActionErr(e instanceof ApiError ? e.message || 'Network error.' : 'Network error during economy action.');
      return false;
    } finally {
      setEconBusy(false);
    }
  };

  const loadDossier = async (tagOverride?: string) => {
    const tag = (tagOverride ?? dossierTag).trim();
    if (!tag) return;
    setDossierBusy(true);
    setActionErr(null);
    try {
      const d = await apiJson<Record<string, unknown>>(
        `/api/admin/economy?view=player&userTag=${encodeURIComponent(tag)}`,
      );
      setDossier(d);
      const p = subObj(d, 'player');
      const t = p ? optStr(p, 'userTag') : null;
      if (t) setDossierTag(t);
    } catch (e) {
      setDossier(null);
      setActionErr(e instanceof ApiError ? e.message || 'Player lookup failed.' : 'Network error during player lookup.');
    } finally {
      setDossierBusy(false);
    }
  };

  const cyberAction = async (payload: Record<string, unknown>, okMsg: string) => {
    const ok = await econAction(payload, okMsg);
    if (ok) {
      const tag = dossier ? optStr(subObj(dossier, 'player'), 'userTag') : null;
      if (tag) await loadDossier(tag);
    }
  };

  const runWalletReset = async () => {
    const ok = await econAction({ action: 'force_wallet_reset' }, 'Wallet reset done.');
    if (ok) await reloadEconStatus();
  };

  /** Re-fetch the economy status strip (post wallet-reset, web fetchStatus parity). */
  const reloadEconStatus = async () => {
    try {
      const d = await apiJson<unknown>('/api/admin/economy');
      if (isObj(d)) setEconStatus(d);
    } catch {
      /* transient */
    }
  };

  // ── CONFIG save / seed (PUT /api/admin/config { updates } · POST /api/admin/config/seed) ──
  const saveConfig = async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(configText);
    } catch {
      setActionErr('Invalid JSON — fix the syntax and try again.');
      return;
    }
    if (!isObj(parsed)) {
      setActionErr('Config JSON must be an object mapping key → value.');
      return;
    }
    const updates: Array<{ key: string; value: unknown }> = [];
    for (const it of configItems) {
      const key = typeof it.key === 'string' ? it.key : '';
      if (!key || !(key in parsed)) continue;
      const next = parsed[key];
      const type = typeof it.type === 'string' ? it.type : 'string';
      const typeOk =
        type === 'number'
          ? typeof next === 'number' && isFinite(next)
          : type === 'boolean'
            ? typeof next === 'boolean'
            : typeof next === 'string';
      if (!typeOk) {
        setActionErr(`Config "${key}" expects a ${type} value.`);
        return;
      }
      if (configOriginal[key] !== next) updates.push({ key, value: next });
    }
    const unknownKeys = Object.keys(parsed).filter((k) => !configItems.some((it) => it.key === k));
    if (unknownKeys.length > 0) {
      setActionErr(`Unknown config key(s): ${unknownKeys.slice(0, 4).join(', ')}${unknownKeys.length > 4 ? '…' : ''}`);
      return;
    }
    if (updates.length === 0) {
      setActionErr('No changes to save.');
      return;
    }
    ask({
      title: 'SAVE GAME CONFIG',
      body: `Apply ${updates.length} config change${updates.length > 1 ? 's' : ''}? Changes take effect immediately on the server.`,
      confirmLabel: 'SAVE',
      run: async () => {
        setConfigBusy(true);
        try {
          const d = await apiJson<unknown>('/api/admin/config', {
            method: 'PUT',
            body: JSON.stringify({ updates }),
          });
          const items = (Array.isArray(d) ? d : []).filter(isObj) as unknown as ConfigItem[];
          if (items.length > 0) {
            setConfigItems(items);
            const map: Record<string, unknown> = {};
            for (const it of items) {
              if (typeof it.key === 'string' && it.key.length > 0) map[it.key] = it.value;
            }
            setConfigOriginal(map);
            setConfigText(JSON.stringify(map, null, 2));
          }
          setActionOk(`${updates.length} config${updates.length > 1 ? 's' : ''} updated successfully.`);
        } catch (e) {
          setActionErr(e instanceof ApiError ? e.message || 'Save failed.' : 'Failed to save configuration.');
        } finally {
          setConfigBusy(false);
        }
      },
    });
  };

  const seedConfig = () => {
    ask({
      title: 'RESET TO DEFAULTS',
      body: 'Re-seed ALL game config values to their shipped defaults? Custom values will be overwritten.',
      danger: true,
      confirmLabel: 'SEED',
      run: async () => {
        setConfigBusy(true);
        try {
          await apiJson('/api/admin/config/seed', { method: 'POST' });
          setActionOk('Defaults re-seeded. Reloading configs…');
          await loadConfig();
        } catch (e) {
          setActionErr(e instanceof ApiError ? e.message || 'Seed failed.' : 'Failed to reset defaults.');
        } finally {
          setConfigBusy(false);
        }
      },
    });
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // Render helpers (one per tab)
  // ═══════════════════════════════════════════════════════════════════════════

  const renderOverview = () => (
    <>
      <Panel style={{ gap: 4 }}>
        <Text style={styles.pName}>Welcome, Administrator</Text>
        <Text style={styles.guideDim}>
          Use this dashboard to manage players, clans, and game settings. Select a quick action below or
          navigate using the tabs above.
        </Text>
      </Panel>

      <MicroLabel>Quick Actions</MicroLabel>
      {(
        [
          {
            title: 'Moderate Clips',
            desc: 'Review pending user-submitted highlights, approve or reject.',
            tab: 'clips' as AdminTab,
            icon: <FilmIcon size={18} color="#34D399" />,
          },
          {
            title: 'Promote Player',
            desc: 'Grant admin privileges or change player roles.',
            tab: 'players' as AdminTab,
            icon: <UsersIcon size={18} color="#34D399" />,
          },
          {
            title: 'Search Players',
            desc: 'Look up player profiles, stats, and activity.',
            tab: 'players' as AdminTab,
            icon: <UsersIcon size={18} color="#34D399" />,
          },
          {
            title: 'View Guide',
            desc: 'Read the admin guide for commands and policies.',
            tab: 'guide' as AdminTab,
            icon: <BookOpenIcon size={18} color="#34D399" />,
          },
          {
            // STN-14: Game Config fires a toast — NO inline editor from here.
            // The inline config editor stays reachable via the 'Config' tab chip.
            title: 'Game Config',
            desc: 'Configure game settings, rates, and features.',
            toast: 'Game config is managed via /admin route.',
            icon: <SettingsIcon size={18} color="#34D399" />,
          },
        ] as Array<{
          title: string;
          desc: string;
          tab?: AdminTab;
          toast?: string;
          icon: React.ReactNode;
        }>
      ).map((a) => (
        <Pressable
          key={a.title}
          onPress={() => {
            haptic('tickOn');
            playSfx('click');
            if (a.toast) {
              clearFeedback();
              if (onToast) {
                onToast(a.toast);
              } else {
                setActionOk(a.toast);
              }
              return;
            }
            if (a.tab) setTab(a.tab);
            clearFeedback();
          }}
        >
          <Panel>
            {/* STN-14: h-10 w-10 rounded-lg bg-emerald-500/10 icon box (web parity) */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={styles.qaIconBox}>{a.icon}</View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.guideText}>{a.title}</Text>
                <Text style={styles.guideDim}>{a.desc}</Text>
              </View>
            </View>
          </Panel>
        </Pressable>
      ))}

      {/* STN-14: 3-card info row with colored icon boxes (web bg-red/info/amber-500/10) */}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Panel style={{ flex: 1 }}>
          <View style={styles.infoIconRed}>
            <ShieldCheckIcon size={18} color="#F87171" />
          </View>
          <MicroLabel>Content Moderation</MicroLabel>
          <Text style={styles.guideDim}>Review & approve clips</Text>
        </Panel>
        <Panel style={{ flex: 1 }}>
          <View style={styles.infoIconInfo}>
            <UsersIcon size={18} color="#64748B" />
          </View>
          <MicroLabel>Player Management</MicroLabel>
          <Text style={styles.guideDim}>Ban, mute, promote</Text>
        </Panel>
        <Panel style={{ flex: 1 }}>
          {/* web uses amber Castle — no CastleIcon in @/lib/icons; Shield is closest */}
          <View style={styles.infoIconAmber}>
            <ShieldIcon size={18} color="#FBBF24" />
          </View>
          <MicroLabel>Clan Management</MicroLabel>
          <Text style={styles.guideDim}>Disband, rename, edit</Text>
        </Panel>
      </View>
    </>
  );

  // ── Analytics renderer — structured sections from GET /api/admin/dashboard ──
  const renderAnalytics = () => {
    if (!dash) {
      return <EmptyState title="NO DASHBOARD DATA" hint="The dashboard API returned no payload." />;
    }
    const r = subObj(dash, 'revenue');
    const a = subObj(dash, 'analytics');
    const e = subObj(dash, 'economy');
    const p = subObj(dash, 'pass');
    const ads = subObj(dash, 'ads');
    const c = subObj(dash, 'cheat');
    const ch = subObj(dash, 'championship');
    const cl = subObj(dash, 'clans');
    const ar = subObj(dash, 'arenas');
    const er = subObj(dash, 'errors');
    const m = subObj(dash, 'moderation');
    const totalPlayers = num(a?.['totalPlayers'], 0);

    // Shared ad platform rows (revenue + ads tabs).
    const bp = tab === 'revenue' ? subObj(subObj(r, 'ads'), 'byPlatform') : subObj(ads, 'byPlatform');
    const platStat = (key: string): Record<string, unknown> => subObj(bp, key) ?? {};
    const platViews = (key: string): number => num(platStat(key)['views'], 0);
    const platRev = (key: string): number => num(subObj(platStat(key), 'revenue')?.['allTime'], 0);

    if (tab === 'revenue') {
      const iap = subObj(r, 'iap');
      const passes = subObj(r, 'passes');
      const rad = subObj(r, 'ads');
      const totals = subObj(r, 'totals');
      const infra = subObj(r, 'infra');
      const iapAll = num(iap?.['allTime']) + num(passes?.['allTime']);
      const adViewsTotal = platViews('android') + platViews('ios');
      const mobileAdRev = platRev('android') + platRev('ios');
      const desktopAdRev = platRev('web');
      const unknownAdViews = platViews('unknown');
      return (
        <>
          <MicroLabel>Revenue Dashboard</MicroLabel>
          <MetricRow>
            <MetricCard label="Today" value={fmtMoney(num(iap?.['today']) + num(passes?.['today']) + num(rad?.['today']))} sub="IAP + Ads" />
            <MetricCard label="This Week" value={fmtMoney(num(iap?.['week']) + num(passes?.['week']) + num(rad?.['week']))} sub="IAP + Ads" />
          </MetricRow>
          <MetricRow>
            <MetricCard label="This Month" value={fmtMoney(num(totals?.['monthlyRevenue']))} sub="IAP + Ads" />
            <MetricCard label="All-Time" value={fmtMoney(num(totals?.['revenue']))} sub="IAP + Ads" />
          </MetricRow>
          <Panel style={{ gap: 4 }}>
            <MicroLabel>IAP Revenue</MicroLabel>
            <Text style={[styles.metricValue, { color: theme.success }]}>{fmtMoney(iapAll)}</Text>
            <Text style={styles.metricSub}>{`Chips ${fmtMoney(num(iap?.['allTime']))} · Pass ${fmtMoney(num(passes?.['allTime']))}`}</Text>
            <Text style={styles.metricSub}>{`Month: ${fmtMoney(num(iap?.['month']) + num(passes?.['month']))}`}</Text>
          </Panel>
          <Panel style={{ gap: 4 }}>
            <MicroLabel>Ad Revenue (est.)</MicroLabel>
            <Text style={[styles.metricValue, { color: theme.info }]}>{fmtMoney(num(rad?.['allTime']))}</Text>
            <Text style={styles.metricSub}>{`@ ~${fmtMoney(num(rad?.['cpm']))} blended CPM`}</Text>
            <Text style={styles.metricSub}>{`Month: ${fmtMoney(num(rad?.['month']))}`}</Text>
          </Panel>
          <Panel style={{ gap: 4 }}>
            <MicroLabel>Infrastructure Cost</MicroLabel>
            <Text style={[styles.metricValue, { color: theme.danger }]}>{`${fmtMoney(num(infra?.['monthlyCost']))}/mo`}</Text>
            <Text style={styles.metricSub}>VPS + services</Text>
            <Text style={styles.metricSub}>
              {`Profit: ${fmtMoney(num(totals?.['profit']))}/mo`}
            </Text>
          </Panel>
          <Panel style={{ gap: 6 }}>
            <MicroLabel>Ad Revenue by Platform (All-Time)</MicroLabel>
            <Row left={<Text style={styles.guideText}>📱 Android (AdMob)</Text>} right={<Text style={styles.monVal}>{`${fmtNum(platViews('android'))} views · ${fmtMoney(platRev('android'))}`}</Text>} />
            <Row left={<Text style={styles.guideText}>📱 iOS (AdMob)</Text>} right={<Text style={styles.monVal}>{`${fmtNum(platViews('ios'))} views · ${fmtMoney(platRev('ios'))}`}</Text>} />
            <Row left={<Text style={styles.guideText}>🖥️ Desktop (Web AdSense)</Text>} right={<Text style={styles.monVal}>{`${fmtNum(platViews('web'))} views · ${fmtMoney(platRev('web'))}`}</Text>} />
            {unknownAdViews > 0 ? (
              <Row left={<Text style={styles.guideDim}>❓ Unknown (pre-tracking)</Text>} right={<Text style={styles.guideDim}>{`${fmtNum(unknownAdViews)} views · ${fmtMoney(platRev('unknown'))}`}</Text>} />
            ) : null}
            <Row left={<Text style={[styles.guideText, { color: theme.success, fontWeight: '800' }]}>📱 Mobile total (Android + iOS)</Text>} right={<Text style={[styles.monVal, { color: theme.success }]}>{`${fmtNum(adViewsTotal)} views · ${fmtMoney(mobileAdRev)}`}</Text>} />
            <Row left={<Text style={[styles.guideText, { color: theme.info, fontWeight: '800' }]}>🖥️ Desktop total (Web)</Text>} right={<Text style={[styles.monVal, { color: theme.info }]}>{`${fmtNum(platViews('web'))} views · ${fmtMoney(desktopAdRev)}`}</Text>} />
          </Panel>
          <MetricRow>
            <MetricCard label="ARPU" value={fmtMoney(num(totals?.['arpu']))} sub="revenue per player (all-time)" />
            <MetricCard label="ARPDAU" value={fmtMoney(num(totals?.['arpDAU']))} sub="revenue per DAU (today)" />
          </MetricRow>
        </>
      );
    }

    if (tab === 'analytics') {
      const retention = subObj(a, 'retention');
      const geo = subArr(a, 'geoDistribution');
      return (
        <>
          <MicroLabel>Player Analytics</MicroLabel>
          <MetricRow>
            <MetricCard label="DAU" value={fmtNum(num(a?.['dau']))} sub="unique players today" />
            <MetricCard label="MAU" value={fmtNum(num(a?.['mau']))} sub="last 30 days" />
          </MetricRow>
          <MetricRow>
            <MetricCard label="New Today" value={fmtNum(num(a?.['newPlayersToday']))} sub="registrations" />
            <MetricCard label="Churned" value={fmtNum(num(a?.['churnedPlayers']))} sub="inactive 7+ days" />
          </MetricRow>
          <MetricRow>
            <MetricCard label="Stickiness" value={`${num(retention?.['dauMauRatio']).toFixed(1)}%`} sub="DAU/MAU ratio" />
            <MetricCard label="New This Week" value={fmtNum(num(a?.['newPlayersWeek']))} sub="last 7 days" />
          </MetricRow>
          {geo.length > 0 ? (
            <Panel style={{ gap: 6 }}>
              <MicroLabel>Geographic Distribution (Top 10)</MicroLabel>
              {geo.slice(0, 10).map((g, i) => (
                <Row
                  key={`geo-${i}`}
                  left={<Text style={styles.monRegion}>{pickStr(g, ['country'], '—')}</Text>}
                  right={<Text style={styles.monVal}>{`${fmtNum(num(g['count']))} players`}</Text>}
                />
              ))}
            </Panel>
          ) : null}
        </>
      );
    }

    if (tab === 'economy-health') {
      const faucet = subObj(e, 'faucetToday');
      const sink = subObj(e, 'sinkToday');
      const inflation = num(e?.['inflationRate']);
      return (
        <>
          <MicroLabel>Economy Health</MicroLabel>
          <MetricRow>
            <MetricCard label="Chips in Circulation" value={fmtNum(num(e?.['totalChipsInCirculation']))} sub="total banked" />
          </MetricRow>
          <MetricRow>
            <MetricCard label="Faucet (24h)" value={fmtNum(num(faucet?.['total']))} sub="chips created" />
            <MetricCard label="Sink (24h)" value={fmtNum(num(sink?.['total']))} sub="chips destroyed" />
          </MetricRow>
          <Panel style={{ gap: 6 }}>
            <MicroLabel>Chip Flow Breakdown (Today)</MicroLabel>
            <Row left={<Text style={[styles.guideText, { color: theme.success }]}>↑ Hourly claims</Text>} right={<Text style={styles.monVal}>{fmtNum(num(faucet?.['hourly']))}</Text>} />
            <Row left={<Text style={[styles.guideText, { color: theme.success }]}>↑ Ad rewards</Text>} right={<Text style={styles.monVal}>{fmtNum(num(faucet?.['ads']))}</Text>} />
            <Row left={<Text style={[styles.guideText, { color: theme.success }]}>↑ Extractions</Text>} right={<Text style={styles.monVal}>{fmtNum(num(faucet?.['extractions']))}</Text>} />
            <Row left={<Text style={[styles.guideText, { color: theme.danger }]}>↓ Deaths (Arena Entry loss)</Text>} right={<Text style={styles.monVal}>{fmtNum(num(sink?.['deaths']))}</Text>} />
            <Row
              left={
                <Text style={[styles.guideText, { fontWeight: '800', color: inflation >= 0 ? theme.warning : theme.success }]}>
                  {inflation >= 0 ? '⚠ Net inflation' : '✓ Net deflation'}
                </Text>
              }
              right={<Text style={styles.monVal}>{`${inflation >= 0 ? '+' : ''}${fmtNum(inflation)}`}</Text>}
            />
          </Panel>
        </>
      );
    }

    if (tab === 'pass') {
      const tiers = subArr(p, 'tiers');
      return (
        <>
          <MicroLabel>Season Pass Analytics</MicroLabel>
          <MetricRow>
            <MetricCard label="Elite Pass Holders" value={fmtNum(num(p?.['eliteHolders']))} sub="purchased elite" />
            <MetricCard label="Total Players" value={fmtNum(totalPlayers)} sub="potential pass users" />
          </MetricRow>
          {tiers.length > 0 ? (
            <Panel style={{ gap: 8 }}>
              <MicroLabel>{`Tier Claim Distribution (${tiers.length} tiers)`}</MicroLabel>
              <ScrollView style={{ maxHeight: 220 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                <View style={{ gap: 8 }}>
                  {tiers.slice(0, 40).map((t, i) => {
                    const claimed = num(t['claimed']);
                    return (
                      <BarRow
                        key={`tier-${i}`}
                        label={pickStr(t, ['name', 'tier'], `Tier ${i + 1}`)}
                        right={fmtNum(claimed)}
                        pct={(claimed / Math.max(1, totalPlayers)) * 100}
                        color={theme.success}
                      />
                    );
                  })}
                </View>
              </ScrollView>
            </Panel>
          ) : null}
        </>
      );
    }

    if (tab === 'ads') {
      const viewsAll = num(subObj(ads, 'views')?.['allTime'], 0);
      const totalViews = Math.max(1, viewsAll);
      const platformRows = (
        [
          { key: 'android', label: '📱 Android (AdMob)', color: theme.success },
          { key: 'ios', label: '📱 iOS (AdMob)', color: theme.bronze },
          { key: 'web', label: '🖥️ Desktop Web (AdSense)', color: theme.info },
          { key: 'unknown', label: '❓ Unknown', color: theme.info },
        ] as const
      ).filter((pr) => platViews(pr.key) > 0);
      return (
        <>
          <MicroLabel>Ad Performance</MicroLabel>
          <MetricRow>
            <MetricCard label="Views Today" value={fmtNum(num(subObj(ads, 'views')?.['today']))} />
            <MetricCard label="Views Week" value={fmtNum(num(subObj(ads, 'views')?.['week']))} />
          </MetricRow>
          <MetricRow>
            <MetricCard label="Views Month" value={fmtNum(num(subObj(ads, 'views')?.['month']))} />
            <MetricCard label="All-Time" value={fmtNum(viewsAll)} />
          </MetricRow>
          <MetricRow>
            <MetricCard label="Completion Rate" value={`${num(ads?.['completionRate']).toFixed(1)}%`} sub="ads that earned reward" />
            <MetricCard
              label="Est. Revenue"
              value={fmtMoney(num(ads?.['estimatedRevenue']))}
              sub={`@ ~${fmtMoney(num(subObj(r, 'ads')?.['cpm']))} blended CPM`}
            />
          </MetricRow>
          {platformRows.length > 0 ? (
            <Panel style={{ gap: 8 }}>
              <MicroLabel>{`Views by Platform (All-Time) — ${platformRows.length} surfaces`}</MicroLabel>
              {platformRows.map((pr) => {
                const stat = platStat(pr.key);
                const views = num(stat['views'], 0);
                return (
                  <BarRow
                    key={pr.key}
                    label={pr.label}
                    right={`${fmtNum(views)} · ${num(stat['completionRate']).toFixed(0)}% done · ${fmtMoney(platRev(pr.key))}`}
                    pct={(views / totalViews) * 100}
                    color={pr.color}
                  />
                );
              })}
              <Text style={styles.guideDim}>
                Per-platform CPMs are env-tunable (AD_CPM_ANDROID / AD_CPM_IOS / AD_CPM_WEB) · web = desktop revenue
              </Text>
            </Panel>
          ) : null}
        </>
      );
    }

    if (tab === 'cheat') {
      const bannedList = subArr(c, 'bannedList');
      return (
        <>
          <MicroLabel>Cheat Detection & Bans</MicroLabel>
          <MetricRow>
            <MetricCard label="Banned Players" value={fmtNum(num(c?.['bannedCount']))} sub="currently banned" />
            <MetricCard label="Anti-Cheat" value="Active" sub="speed/teleport/score detection" />
          </MetricRow>
          {bannedList.length > 0 ? (
            <Panel style={{ gap: 6 }}>
              <MicroLabel>{`Banned Players (Top 20) — ${bannedList.length} shown`}</MicroLabel>
              <ScrollView style={{ maxHeight: 200 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                <View style={{ gap: 4 }}>
                  {bannedList.slice(0, 20).map((bp2, i) => (
                    <Row
                      key={`ban-${i}`}
                      left={<Text style={[styles.monRegion, { color: theme.danger }]}>{pickStr(bp2, ['userTag'], '—')}</Text>}
                      right={
                        <Text style={styles.guideDim} numberOfLines={1}>
                          {`${pickStr(bp2, ['name'], '')}${optStr(bp2, 'email') ? ` · ${optStr(bp2, 'email')}` : ''}`}
                        </Text>
                      }
                    />
                  ))}
                </View>
              </ScrollView>
            </Panel>
          ) : null}
        </>
      );
    }

    if (tab === 'championship') {
      const days = num(ch?.['daysRemaining']);
      return (
        <>
          <MicroLabel>Championship Tracking</MicroLabel>
          <MetricRow>
            <MetricCard label="Registrations" value={fmtNum(num(ch?.['registrations']))} />
            <MetricCard label="Days Remaining" value={String(days)} sub="until year end" />
          </MetricRow>
          <MetricRow>
            <MetricCard label="Status" value={days > 0 ? 'Active' : 'Ended'} tone={days > 0 ? theme.success : theme.danger} />
          </MetricRow>
        </>
      );
    }

    if (tab === 'clan-stats') {
      return (
        <>
          <MicroLabel>Clan Analytics</MicroLabel>
          <MetricRow>
            <MetricCard label="Total Clans" value={fmtNum(num(cl?.['total']))} />
            <MetricCard label="Active Wars" value={fmtNum(num(cl?.['activeWars']))} />
          </MetricRow>
          <MetricRow>
            <MetricCard label="Completed Wars" value={fmtNum(num(cl?.['completedWars']))} />
            <MetricCard label="Total Escrow" value={fmtNum(num(cl?.['totalEscrow']))} sub="chips deposited" />
          </MetricRow>
        </>
      );
    }

    if (tab === 'arena-util') {
      const popular = subArr(ar, 'popular');
      return (
        <>
          <Row
            left={<MicroLabel>Arena Utilization (7-day)</MicroLabel>}
            right={<Text style={styles.monitorMeta}>{`${num(ar?.['totalTiers'])} tiers total`}</Text>}
          />
          {popular.length > 0 ? (
            <Panel style={{ gap: 6 }}>
              <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                <View style={{ gap: 6 }}>
                  {popular.map((arena, i) => (
                    <Row
                      key={`arena-${i}`}
                      left={<Text style={styles.monRegion}>{pickStr(arena, ['arenaId'], `ARENA ${i + 1}`)}</Text>}
                      right={
                        <Text style={styles.guideDim}>{`${fmtNum(num(arena['matches']))} matches · ${num(arena['avgDuration'])}s avg`}</Text>
                      }
                    />
                  ))}
                </View>
              </ScrollView>
            </Panel>
          ) : (
            <Panel>
              <Text style={styles.guideDim}>No match data in the last 7 days.</Text>
            </Panel>
          )}
        </>
      );
    }

    if (tab === 'errors') {
      const webOnline = boolOf(er, 'webServerOnline');
      const gameOnline = boolOf(er, 'gameServerOnline');
      return (
        <>
          <MicroLabel>Error Rate & System Health</MicroLabel>
          <MetricRow>
            <MetricCard label="Web Server" value={webOnline ? 'Online' : 'Offline'} tone={webOnline ? theme.success : theme.danger} />
            <MetricCard label="Game Server" value={gameOnline ? 'Online' : 'Offline'} tone={gameOnline ? theme.success : theme.danger} />
          </MetricRow>
          <Panel style={{ gap: 4 }}>
            <Text style={styles.guideDim}>• Monitor tab shows live infrastructure metrics (CPU, memory, arenas, players)</Text>
            <Text style={styles.guideDim}>• Sentry integration is ready — set SENTRY_DSN to enable error tracking</Text>
            <Text style={styles.guideDim}>• Game server /health endpoint at :3001/health provides live status</Text>
            <Text style={styles.guideDim}>• Web server /api/health checks all 18 DB tables on each call</Text>
          </Panel>
        </>
      );
    }

    // moderation
    const pendingClips = num(m?.['pendingClips']);
    return (
      <>
        <MicroLabel>Content Moderation Queue</MicroLabel>
        <MetricRow>
          <MetricCard label="Pending Clips" value={fmtNum(pendingClips)} sub="awaiting review" />
          <MetricCard label="Featured Clips" value={fmtNum(num(m?.['featuredClips']))} sub="currently featured" />
        </MetricRow>
        <MetricRow>
          <MetricCard label="Banned Players" value={fmtNum(num(m?.['bannedPlayers']))} sub="see Cheat Log tab for list" />
        </MetricRow>
        {pendingClips > 0 ? (
          <Panel style={{ borderColor: withAlpha(theme.warning, 0x50) }}>
            <Text style={[styles.guideText, { color: theme.warning }]}>
              {`⚠ ${pendingClips} clip(s) pending review. Go to the Clips tab to approve or reject.`}
            </Text>
          </Panel>
        ) : null}
      </>
    );
  };

  // ── CLIPS renderer ──
  const selectedClip = clips.find((c) => c.id === selectedClipId) ?? null;
  const pendingInList = clips.filter((c) => c.status === 'pending').length;

  const renderClips = () => (
    <>
      <Row
        left={<MicroLabel>Clip Moderation — review and manage user-submitted highlights</MicroLabel>}
        right={
          clipCounts.pending > 0 ? (
            <View style={[styles.miniBadge, { backgroundColor: withAlpha(theme.warning, 0x24) }]}>
              <Text style={[styles.miniBadgeText, { color: theme.warning }]}>{`${clipCounts.pending} PENDING`}</Text>
            </View>
          ) : null
        }
      />

      <View style={styles.chipRow}>
        {CLIP_STATUS_TABS.map((t) => (
          <Pressable
            key={t}
            onPress={() => {
              if (clipTab !== t) {
                haptic('tickOn');
                playSfx('click');
                setClipTab(t);
              }
            }}
            style={[styles.chipItem, clipTab === t && styles.chipItemActive]}
          >
            <Text style={[styles.chipText, clipTab === t && styles.chipTextActive]}>
              {`${t} ${clipCounts[t === 'all' ? 'pending' : t] ?? 0}`}
            </Text>
          </Pressable>
        ))}
      </View>

      {clipTab === 'pending' && pendingInList > 1 ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <AdminGhostButton
            label="APPROVE ALL"
            disabled={clipActing === 'bulk'}
            onPress={() =>
              ask({
                title: 'APPROVE ALL CLIPS',
                body: `Approve all ${pendingInList} pending clip(s) in this list? Each action is audit-logged.`,
                confirmLabel: 'APPROVE ALL',
                run: () => handleBulkClipAction('approve'),
              })
            }
            style={styles.actionBtn}
          />
          <DangerButton
            label="REJECT ALL"
            onPress={() =>
              ask({
                title: 'REJECT ALL CLIPS',
                body: `Reject all ${pendingInList} pending clip(s) in this list? Rejected clips are retained for audit but hidden from players.`,
                danger: true,
                confirmLabel: 'REJECT ALL',
                run: () => handleBulkClipAction('reject'),
              })
            }
            style={styles.actionBtn}
          />
        </View>
      ) : null}

      {clipErr ? <Text style={styles.error}>{clipErr}</Text> : null}
      {clipLoading ? <Loading label="LOADING CLIPS…" /> : null}

      {!clipLoading && clips.length === 0 ? (
        <EmptyState
          title={`NO ${clipTab === 'all' ? '' : `${clipTab.toUpperCase()} `}CLIPS`}
          hint={clipTab === 'pending' ? 'All clear! No clips waiting for review.' : undefined}
        />
      ) : null}

      {!clipLoading && clips.length > 0 ? (
        <Panel style={{ gap: 0, paddingVertical: 4 }}>
          <ScrollView style={{ maxHeight: 340 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
            {clips.map((clip, i) => {
              const id = typeof clip.id === 'string' ? clip.id : `clip-${i}`;
              const isSelected = clip.id === selectedClipId;
              return (
                <Pressable
                  key={id}
                  onPress={() => {
                    haptic('tickOn');
                    playSfx('click');
                    setSelectedClipId(isSelected ? null : (clip.id ?? null));
                  }}
                  style={({ pressed }) => [
                    styles.clipRow,
                    isSelected && styles.clipRowSelected,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.pName} numberOfLines={1}>
                      {str(clip.title, 'Untitled clip')}
                      {clip.featured === true ? '  ★' : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 }}>
                      <Text style={styles.rowMetaDim}>{str(clip.player?.name, 'Unknown')}</Text>
                      <ClipStatusBadge status={str(clip.status, 'pending')} />
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </Panel>
      ) : null}

      {/* Clip detail — web split-panel detail column */}
      {selectedClip ? (
        <Panel style={{ gap: 8 }}>
          {selectedClip.thumbnailUrl && typeof selectedClip.thumbnailUrl === 'string' ? (
            <Image
              source={{ uri: selectedClip.thumbnailUrl }}
              style={{ width: '100%', height: 170, borderRadius: 10, backgroundColor: theme.cardAlt }}
              resizeMode="cover"
            />
          ) : null}
          <Text style={styles.pName}>{str(selectedClip.title, 'Untitled clip')}</Text>
          {selectedClip.description && typeof selectedClip.description === 'string' && selectedClip.description.length > 0 ? (
            <Text style={styles.guideDim}>{selectedClip.description}</Text>
          ) : null}
          <Row left={<MicroLabel>Player</MicroLabel>} right={<Text style={styles.monVal}>{`${str(selectedClip.player?.name, '—')} (${str(selectedClip.player?.userTag, '—')})`}</Text>} />
          <Row left={<MicroLabel>Platform</MicroLabel>} right={<Text style={styles.monVal}>{str(selectedClip.platform, '—')}</Text>} />
          {selectedClip.arenaName ? (
            <Row left={<MicroLabel>Arena</MicroLabel>} right={<Text style={styles.monVal}>{str(selectedClip.arenaName)}</Text>} />
          ) : null}
          {num(selectedClip.chipsExtracted, 0) > 0 ? (
            <Row left={<MicroLabel>Chips</MicroLabel>} right={<Text style={styles.monVal}>{num(selectedClip.chipsExtracted).toLocaleString('en-IN')}</Text>} />
          ) : null}
          {num(selectedClip.kills, 0) > 0 ? (
            <Row left={<MicroLabel>Kills</MicroLabel>} right={<Text style={styles.monVal}>{String(num(selectedClip.kills))}</Text>} />
          ) : null}
          {optStr(selectedClip, 'createdAt') ? (
            <Row left={<MicroLabel>Submitted</MicroLabel>} right={<Text style={styles.monVal}>{timeAgo(str(selectedClip.createdAt))}</Text>} />
          ) : null}
          {optStr(selectedClip, 'reviewedAt') ? (
            <Row left={<MicroLabel>Reviewed</MicroLabel>} right={<Text style={styles.monVal}>{timeAgo(str(selectedClip.reviewedAt))}</Text>} />
          ) : null}
          {optStr(selectedClip, 'url') ? (
            <View style={styles.guideBox}>
              <MicroLabel>Video URL</MicroLabel>
              <Text style={[styles.monVal, { color: theme.danger }]} numberOfLines={3}>
                {str(selectedClip.url)}
              </Text>
            </View>
          ) : null}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {selectedClip.status === 'pending' ? (
              <>
                <GoldButton
                  label={clipActing === selectedClip.id ? '…' : 'APPROVE'}
                  disabled={clipActing !== null}
                  onPress={() => void handleClipAction(str(selectedClip.id, ''), 'approve')}
                  style={{ flex: 1 }}
                />
                <DangerButton
                  label={clipActing === selectedClip.id ? '…' : 'REJECT'}
                  onPress={() =>
                    ask({
                      title: 'REJECT CLIP',
                      body: `Reject "${str(selectedClip.title, 'Untitled clip')}"? It will be hidden from players but retained for audit.`,
                      danger: true,
                      confirmLabel: 'REJECT',
                      run: () => handleClipAction(str(selectedClip.id, ''), 'reject'),
                    })
                  }
                  style={{ flex: 1 }}
                />
              </>
            ) : (
              <>
                <View style={{ flex: 1, justifyContent: 'center' }}>
                  <ClipStatusBadge status={str(selectedClip.status, '')} />
                </View>
                {selectedClip.status === 'approved' ? (
                  <AdminGhostButton
                    label={selectedClip.featured ? 'UNFEATURE' : 'FEATURE ★'}
                    disabled={clipActing !== null}
                    onPress={() => void handleClipAction(str(selectedClip.id, ''), selectedClip.featured ? 'unfeature' : 'feature')}
                    style={styles.actionBtn}
                  />
                ) : null}
              </>
            )}
          </View>
        </Panel>
      ) : null}

      <PagFooter
        page={clipPage}
        pageSize={clipPageSize}
        total={clipTotal}
        onPage={setClipPage}
        onPageSize={(n) => {
          setClipPageSize(n);
          setClipPage(1);
        }}
      />
    </>
  );

  // ── CLANS renderer ──
  const renderClans = () => {
    const clan = selectedClan;
    const nextLevelXp = clan ? xpForLevel(num(clan.level, 1) + 1) : 0;
    const xpPct = clan ? Math.min((num(clan.xp) / Math.max(1, nextLevelXp)) * 100, 99.9) : 0;
    return (
      <>
        <Panel style={{ gap: 8 }}>
          <TextInput
            style={styles.input}
            placeholder="Search by name or tag…"
            placeholderTextColor="#475569"
            value={clansSearchInput}
            onChangeText={setClansSearchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Row
            left={<Text style={styles.monitorMeta}>{clansLoading ? '—' : `${clans.length} clan${clans.length !== 1 ? 's' : ''}`}</Text>}
            right={
              <GhostButton
                label="REFRESH"
                onPress={() => setClansTick((t) => t + 1)}
                style={styles.actionBtn}
              />
            }
          />
        </Panel>

        {clansErr ? (
          <Panel style={{ borderColor: withAlpha(theme.danger, 0x50) }}>
            <Text style={styles.error}>{clansErr}</Text>
            <GhostButton label="RETRY" onPress={() => setClansTick((t) => t + 1)} style={styles.retryBtn} />
          </Panel>
        ) : null}

        {!clansLoading && !clansErr && clans.length === 0 ? (
          <EmptyState
            title="NO CLANS"
            hint={clansSearchTerm ? 'No clans match your search.' : 'No clans found.'}
          />
        ) : null}

        {!clansLoading && clans.length > 0 ? (
          <>
            <Panel style={{ gap: 0, paddingVertical: 4 }}>
              <ScrollView style={{ maxHeight: 300 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                {clans.map((c, i) => {
                  const tag = pickStr(c, ['tag'], `CLAN-${i + 1}`);
                  const isSelected = tag === selectedClanTag;
                  const lv = num(c['level'], 1);
                  const nextXp = xpForLevel(lv + 1);
                  const pct = Math.min((num(c['xp']) / Math.max(1, nextXp)) * 100, 99.9);
                  return (
                    <Pressable
                      key={`${tag}-${i}`}
                      onPress={() => {
                        haptic('tickOn');
                        playSfx('click');
                        if (isSelected) {
                          setSelectedClanTag(null);
                        } else {
                          openClanDetail(c);
                        }
                      }}
                      style={({ pressed }) => [
                        styles.clipRow,
                        isSelected && styles.clipRowSelected,
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={styles.pName} numberOfLines={1}>
                            {`${str(c['emblem'], '🏴')} ${str(c['name'], tag)}`}
                          </Text>
                          <Text style={styles.pTag}>{`#${tag}`}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 3 }}>
                          <Text style={styles.rowMetaDim}>{`${num(c['memberCount'])} members`}</Text>
                          <Text style={styles.rowMeta}>{`Lv ${lv}`}</Text>
                          <Text style={styles.rowMetaDim}>{optStr(c, 'createdAt') ? timeAgo(str(c['createdAt'])) : ''}</Text>
                        </View>
                        <View style={{ marginTop: 5, gap: 2 }}>
                          <Row
                            left={<Text style={styles.guideDim}>XP</Text>}
                            right={<Text style={styles.guideDim}>{`${shortNum(num(c['xp']))} / ${shortNum(nextXp)}`}</Text>}
                          />
                          <View style={styles.barTrack}>
                            <View style={[styles.barFill, { width: `${pct}%` as DimensionValue, backgroundColor: theme.warning }]} />
                          </View>
                        </View>
                      </View>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Panel>

            {/* ── Clan detail panel ── */}
            {clan ? (
              <Panel style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={styles.pName}>{`${str(clan['emblem'], '🏴')} ${str(clan['name'], '—')}`}</Text>
                  <Text style={styles.pTag}>{`#${pickStr(clan, ['tag'], '—')}`}</Text>
                  <MiniBadge label={`Level ${num(clan['level'], 1)}`} tone="amber" />
                </View>
                {str(clan['description'], '') ? <Text style={styles.guideDim}>{str(clan['description'], '')}</Text> : null}

                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <GhostButton
                    label="EDIT INFO"
                    onPress={() => {
                      setShowClanEdit(!showClanEdit);
                      setShowClanStats(false);
                    }}
                    style={styles.actionBtn}
                  />
                  <GhostButton
                    label="ADJUST STATS"
                    onPress={() => {
                      setShowClanStats(!showClanStats);
                      setShowClanEdit(false);
                    }}
                    style={styles.actionBtn}
                  />
                  <AdminGhostButton
                    label={showMembers ? 'HIDE MEMBERS' : `VIEW MEMBERS (${num(clan['memberCount'])})`}
                    disabled={membersLoading}
                    onPress={() => {
                      if (showMembers) {
                        setShowMembers(false);
                        setClanMembers([]);
                      } else {
                        setShowMembers(true);
                        void fetchClanMembers(pickStr(clan, ['tag'], ''));
                      }
                    }}
                    style={styles.actionBtn}
                  />
                  <DangerButton
                    label="DISBAND CLAN"
                    onPress={() =>
                      ask({
                        title: 'DISBAN CLAN',
                        body: `Force-dissolve clan ${pickStr(clan, ['tag'], '?')} (${str(clan['name'], '?')})? Active wars are cancelled with escrowed wagers refunded; this clan's escrow share goes to its Leader. Audit-logged as clan_disband.`,
                        danger: true,
                        confirmLabel: 'CONFIRM DISBAND',
                        run: () => handleClanDisband(),
                      })
                    }
                    style={styles.actionBtn}
                  />
                </View>

                {/* Edit info panel */}
                {showClanEdit ? (
                  <View style={{ gap: 8 }}>
                    <MicroLabel>Clan Name</MicroLabel>
                    <TextInput
                      style={styles.input}
                      value={editName}
                      onChangeText={setEditName}
                      maxLength={30}
                      autoCapitalize="none"
                    />
                    <MicroLabel>Description</MicroLabel>
                    <TextInput
                      style={[styles.input, { minHeight: 60 }]}
                      value={editDesc}
                      onChangeText={setEditDesc}
                      maxLength={200}
                      multiline
                    />
                    <MicroLabel>Emblem (emoji, max 4 chars)</MicroLabel>
                    <TextInput style={styles.input} value={editEmblem} onChangeText={setEditEmblem} maxLength={4} />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <GhostButton label="CANCEL" onPress={() => setShowClanEdit(false)} style={{ flex: 1 }} />
                      <GoldButton
                        label={clanBusy ? '…' : 'SAVE CHANGES'}
                        disabled={clanBusy || editName.trim().length < 3}
                        onPress={() => void handleClanEditSave()}
                        style={{ flex: 1 }}
                      />
                    </View>
                  </View>
                ) : null}

                {/* Adjust stats panel */}
                {showClanStats ? (
                  <View style={{ gap: 8 }}>
                    <MicroLabel>Level (1-99, resets XP to 0)</MicroLabel>
                    <TextInput style={styles.input} value={statLevel} onChangeText={setStatLevel} keyboardType="number-pad" />
                    <MicroLabel>XP (current experience points)</MicroLabel>
                    <TextInput style={styles.input} value={statXp} onChangeText={setStatXp} keyboardType="number-pad" />
                    <MicroLabel>Banked Chips (treasury balance)</MicroLabel>
                    <TextInput style={styles.input} value={statChips} onChangeText={setStatChips} keyboardType="number-pad" />
                    <MicroLabel>Total Deposited (lifetime)</MicroLabel>
                    <TextInput style={styles.input} value={statTotalDep} onChangeText={setStatTotalDep} keyboardType="number-pad" />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <GhostButton label="CANCEL" onPress={() => setShowClanStats(false)} style={{ flex: 1 }} />
                      <GoldButton
                        label={clanBusy ? '…' : 'APPLY'}
                        disabled={clanBusy}
                        onPress={() => void handleClanStatSave()}
                        style={{ flex: 1 }}
                      />
                    </View>
                  </View>
                ) : null}

                {/* XP progress */}
                <View style={{ gap: 3 }}>
                  <Row
                    left={<MicroLabel>Experience Progress</MicroLabel>}
                    right={<Text style={styles.guideDim}>{`${shortNum(num(clan['xp']))} / ${shortNum(nextLevelXp)} XP`}</Text>}
                  />
                  <View style={styles.barTrack}>
                    <View style={[styles.barFill, { width: `${xpPct}%` as DimensionValue, backgroundColor: theme.warning }]} />
                  </View>
                  <Text style={styles.guideDim}>{`${xpPct.toFixed(1)}% to Level ${num(clan['level'], 1) + 1}`}</Text>
                </View>

                {/* Members list */}
                {showMembers ? (
                  <View style={{ gap: 8 }}>
                    <Row
                      left={<MicroLabel>{`Members (${clanMembers.length})`}</MicroLabel>}
                      right={
                        <Pressable onPress={() => { setShowMembers(false); setClanMembers([]); }}>
                          <Text style={styles.guideDim}>▲</Text>
                        </Pressable>
                      }
                    />
                    {membersLoading ? (
                      <Loading label="LOADING MEMBERS…" />
                    ) : clanMembers.length === 0 ? (
                      <Text style={styles.guideDim}>No members found.</Text>
                    ) : (
                      <ScrollView style={{ maxHeight: 240 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                        <View style={{ gap: 6 }}>
                          {clanMembers.map((mm, i) => {
                            const mTag = pickStr(mm, ['userTag'], `member-${i}`);
                            const rank = typeof mm.clanRank === 'string' ? mm.clanRank : null;
                            return (
                              <Row
                                key={`${mTag}-${i}`}
                                left={
                                  <View style={{ flex: 1, minWidth: 0 }}>
                                    <Text style={styles.monVal} numberOfLines={1}>
                                      {`${str(mm['name'], mTag)} #${mTag}`}
                                    </Text>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
                                      <RankBadge rank={rank} />
                                      <Text style={styles.rowMetaDim}>{`Lv ${num(mm['level'])}`}</Text>
                                      <Text style={[styles.rowMetaDim, { color: theme.success }]}>{`${shortNum(num(mm['bankedChips']))}c`}</Text>
                                    </View>
                                  </View>
                                }
                                right={
                                  rank !== 'Leader' ? (
                                    <View style={{ flexDirection: 'row', gap: 6 }}>
                                      <AdminGhostButton
                                        label={rank === 'Co-Leader' ? 'DEMOTE' : 'PROMOTE'}
                                        disabled={clanBusy}
                                        onPress={() => void handleClanPromote(mTag, rank === 'Co-Leader' ? 'Viper' : 'Co-Leader')}
                                        style={styles.actionBtn}
                                      />
                                      <DangerButton
                                        label="KICK"
                                        onPress={() =>
                                          ask({
                                            title: 'KICK MEMBER',
                                            body: `Remove ${str(mm['name'], mTag)} (#${mTag}) from clan ${pickStr(clan, ['tag'], '?')}?`,
                                            danger: true,
                                            confirmLabel: 'KICK',
                                            run: () => handleClanKick(mTag),
                                          })
                                        }
                                        style={styles.actionBtn}
                                      />
                                    </View>
                                  ) : (
                                    <MiniBadge label="Leader" tone="amber" />
                                  )
                                }
                              />
                            );
                          })}
                        </View>
                      </ScrollView>
                    )}
                  </View>
                ) : null}

                {/* Stats grid */}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Stat label="MEMBERS" value={String(num(clan['memberCount']))} />
                  <Stat label="BANKED CHIPS" value={shortNum(num(clan['bankedChips']))} />
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Stat label="TOTAL DEPOSITED" value={shortNum(num(clan['totalDeposited']))} />
                  <Stat label="LEVEL" value={String(num(clan['level'], 1))} />
                </View>

                <Row
                  left={<Text style={styles.guideDim}>{optStr(clan, 'createdAt') ? `Created ${timeAgo(str(clan['createdAt']))}` : '—'}</Text>}
                  right={<Text style={styles.guideDim}>{optStr(clan, 'createdAt') ? new Date(str(clan['createdAt'])).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : ''}</Text>}
                />
              </Panel>
            ) : (
              <Panel style={{ gap: 4 }}>
                <Text style={styles.guideText}>Select a clan to manage</Text>
                <Text style={styles.guideDim}>Disband, edit, kick members, adjust stats</Text>
              </Panel>
            )}

            <PagFooter
              page={clansPage}
              pageSize={clansPageSize}
              total={clansTotal}
              onPage={setClansPage}
              onPageSize={(n) => {
                setClansPageSize(n);
                setClansPage(1);
              }}
            />
          </>
        ) : null}
      </>
    );
  };

  // ── ECONOMY (Transactions) renderer ──
  const econWalletReset = subObj(econStatus, 'walletReset');
  const econPlans = subArr(econStatus, 'plans');
  const dossierPlayer = dossier ? subObj(dossier, 'player') : null;
  const dossierCyber = dossier ? subObj(dossier, 'cyber') : null;
  const dossierClaims = dossier ? subObj(dossier, 'claims') : null;
  const effCyberToday =
    dossierCyber && optStr(dossierCyber, 'passXpDate') === new Date().toISOString().slice(0, 10)
      ? num(dossierCyber['passXpToday'])
      : 0;
  const claimedFreeTxt = Array.isArray(dossierCyber?.['claimedFree'])
    ? (dossierCyber?.['claimedFree'] as unknown[]).map(String).join(',') || '—'
    : '—';
  const claimedEliteTxt = Array.isArray(dossierCyber?.['claimedElite'])
    ? (dossierCyber?.['claimedElite'] as unknown[]).map(String).join(',') || '—'
    : '—';

  const storeBadge = (s: string) => (
    <MiniBadge label={s} tone={s === 'admin' ? 'amber' : s === 'play' ? 'green' : 'info'} />
  );

  const renderEconomy = () => (
    <>
      <MicroLabel>Economy — Time Pass & Tickets</MicroLabel>

      {/* Status strip */}
      {econStatus ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Stat label="ACTIVE PASSES" value={String(num(econStatus['activePasses']))} />
            <Stat label="TICKETS IN CIRCULATION" value={num(econStatus['totalTickets']).toLocaleString('en-IN')} />
          </View>
          <Panel style={{ gap: 4 }}>
            <Row
              left={<MicroLabel>Wallet reset (Jan 1)</MicroLabel>}
              right={
                <MiniBadge
                  label={boolOf(econWalletReset, 'resetDue') ? 'RESET DUE' : 'No reset pending'}
                  tone={boolOf(econWalletReset, 'resetDue') ? 'amber' : 'muted'}
                />
              }
            />
            <Row
              left={<Text style={styles.monLabel}>Years</Text>}
              right={<Text style={styles.monVal}>{`Last: ${num(econWalletReset?.['lastResetYear'])} · Now: ${num(econWalletReset?.['currentIstYear'])}`}</Text>}
            />
            {!boolOf(econWalletReset, 'resetEnabled') ? (
              <Text style={styles.guideDim}>ADMIN_FORCE_WALLET_RESET flag is off on the server.</Text>
            ) : null}
          </Panel>
        </>
      ) : null}

      {/* Guarded force wallet reset (double-gated like web) */}
      <Panel style={{ borderColor: withAlpha(theme.danger, 0x40), gap: 8 }}>
        <Text style={styles.guideText}>
          <Text style={{ fontWeight: '800', color: theme.danger }}>Force wallet reset</Text>
          {' — zeroes EVERY player\'s bankedChips immediately (Jan-1 style). Stats, passes and tickets are kept.'}
        </Text>
        <DangerButton
          label="RESET ALL WALLETS"
          disabled={!boolOf(econWalletReset, 'resetEnabled')}
          onPress={() =>
            ask({
              title: 'FORCE WALLET RESET',
              body:
                "This wipes EVERY player's bankedChips to 0. It cannot be undone from this panel. Stats, passes and tickets are kept. Type RESET to confirm.",
              danger: true,
              confirmLabel: 'EXECUTE',
              requireText: 'RESET',
              run: () => runWalletReset(),
            })
          }
          style={styles.actionBtn}
        />
        {!boolOf(econWalletReset, 'resetEnabled') ? (
          <Text style={styles.guideDim}>Disabled: set ADMIN_FORCE_WALLET_RESET=1 on the server to enable.</Text>
        ) : null}
      </Panel>

      {/* View switcher */}
      <View style={styles.chipRow}>
        {(
          [
            { id: 'orders', label: 'Pass Orders' },
            { id: 'ledger', label: 'Ticket Ledger' },
            { id: 'cosmetics', label: 'Cosmetics' },
            { id: 'player', label: 'Player Dossier' },
          ] as const
        ).map((v) => (
          <Pressable
            key={v.id}
            onPress={() => {
              if (econView !== v.id) {
                haptic('tickOn');
                playSfx('click');
                setEconView(v.id);
                setEconOffset(0);
              }
            }}
            style={[styles.chipItem, econView === v.id && styles.chipItemActive]}
          >
            <Text style={[styles.chipText, econView === v.id && styles.chipTextActive]}>{v.label}</Text>
          </Pressable>
        ))}
      </View>

      {/* Filters (view-specific, web economy-tab.tsx) */}
      {econView !== 'player' ? (
        <Panel style={{ gap: 8 }}>
          <TextInput
            style={styles.input}
            placeholder="player tag"
            placeholderTextColor="#475569"
            value={econUser}
            onChangeText={(t) => {
              setEconUser(t);
              setEconOffset(0);
            }}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {econView === 'orders' ? (
            <>
              <ChipSelect
                options={ECON_STORES}
                value={econStore}
                onChange={(v) => {
                  setEconStore(v);
                  setEconOffset(0);
                }}
              />
              <TextInput
                style={styles.input}
                placeholder="SKU (e.g. pass-30d)"
                placeholderTextColor="#475569"
                value={econSku}
                onChangeText={(t) => {
                  setEconSku(t);
                  setEconOffset(0);
                }}
                autoCapitalize="none"
                autoCorrect={false}
              />
            </>
          ) : econView === 'cosmetics' ? (
            <ChipSelect
              options={ECON_COS_TYPES}
              value={econType}
              onChange={(v) => {
                setEconType(v);
                setEconOffset(0);
              }}
            />
          ) : (
            <ChipSelect
              options={ECON_REASONS}
              value={econReason}
              onChange={(v) => {
                setEconReason(v);
                setEconOffset(0);
              }}
            />
          )}
        </Panel>
      ) : null}

      {/* Cosmetics lifetime breakdown (global, filter-independent) */}
      {econView === 'cosmetics' && econByType.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <MicroLabel>Lifetime</MicroLabel>
          {econByType.map((g, i) => {
            const chips = num(g['chips']);
            return (
              <View key={`bt-${i}`} style={styles.chipItem}>
                <Text style={styles.chipText}>
                  {`${pickStr(g, ['itemType'], '—')} · ${num(g['count'])} rows · ${chips === 0 ? '±0c' : `${chips > 0 ? '+' : ''}${chips.toLocaleString('en-IN')}c`}`}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {econLoading ? <Loading label="LOADING…" /> : null}

      {/* ── Rows: orders ── */}
      {econView === 'orders' && !econLoading ? (
        <>
          {econOrders.length === 0 ? (
            <EmptyState
              title="NO PASS ORDERS MATCH"
              hint="Admin grants show store=admin; real purchases show play/appstore."
            />
          ) : (
            econOrders.map((o, i) => (
              <Panel key={`ord-${i}`} style={{ gap: 4 }}>
                <Row left={<MicroLabel>When</MicroLabel>} right={<Text style={styles.guideDim}>{fmtWhen(str(o['createdAt'], ''))}</Text>} />
                <Row
                  left={<MicroLabel>Player</MicroLabel>}
                  right={<Text style={styles.monVal}>{`${pickStr(o, ['userTag'], '—')} ${str(o['playerName'], '')}`}</Text>}
                />
                <Row left={<MicroLabel>Store</MicroLabel>} right={storeBadge(str(o['store'], '—'))} />
                <Row left={<MicroLabel>SKU</MicroLabel>} right={<Text style={styles.monVal}>{`${str(o['sku'], '—')} (${num(o['durationDays'])}d)`}</Text>} />
                <Row left={<MicroLabel>Price</MicroLabel>} right={<Text style={styles.monVal}>{str(o['store'], '') === 'admin' ? '—' : fmtUsdMicros(num(o['priceUsdMicros']))}</Text>} />
                <Row left={<MicroLabel>Tickets</MicroLabel>} right={<Text style={[styles.monVal, { color: theme.goldBright }]}>{`+${num(o['ticketsGranted'])}`}</Text>} />
                <Row left={<MicroLabel>Pass until</MicroLabel>} right={<Text style={styles.guideDim}>{optStr(o, 'adFreeUntilAfter') ? fmtDaysLeft(str(o['adFreeUntilAfter'])) : '—'}</Text>} />
              </Panel>
            ))
          )}
          <PagFooter
            page={Math.floor(econOffset / econPageSize) + 1}
            pageSize={econPageSize}
            total={econTotal}
            onPage={(pg) => setEconOffset((pg - 1) * econPageSize)}
            onPageSize={(n) => {
              setEconPageSize(n);
              setEconOffset(0);
            }}
          />
        </>
      ) : null}

      {/* ── Rows: ledger ── */}
      {econView === 'ledger' && !econLoading ? (
        <>
          {econLedger.length === 0 ? (
            <EmptyState title="NO TICKET MOVEMENTS MATCH" hint="Every grant/spend lands here." />
          ) : (
            econLedger.map((r, i) => {
              const delta = num(r['delta']);
              return (
                <Panel key={`led-${i}`} style={{ gap: 4 }}>
                  <Row left={<MicroLabel>When</MicroLabel>} right={<Text style={styles.guideDim}>{fmtWhen(str(r['createdAt'], ''))}</Text>} />
                  <Row left={<MicroLabel>Player</MicroLabel>} right={<Text style={styles.monVal}>{`${pickStr(r, ['userTag'], '—')} ${str(r['playerName'], '')}`}</Text>} />
                  <Row
                    left={<MicroLabel>Delta</MicroLabel>}
                    right={<Text style={[styles.monVal, { color: delta > 0 ? theme.success : theme.danger }]}>{delta > 0 ? `+${delta}` : String(delta)}</Text>}
                  />
                  <Row left={<MicroLabel>Reason</MicroLabel>} right={<Text style={styles.monVal}>{str(r['reason'], '—')}</Text>} />
                  <Row left={<MicroLabel>Ref</MicroLabel>} right={<Text style={styles.guideDim} numberOfLines={1}>{optStr(r, 'refId') ?? '—'}</Text>} />
                </Panel>
              );
            })
          )}
          <PagFooter
            page={Math.floor(econOffset / econPageSize) + 1}
            pageSize={econPageSize}
            total={econTotal}
            onPage={(pg) => setEconOffset((pg - 1) * econPageSize)}
            onPageSize={(n) => {
              setEconPageSize(n);
              setEconOffset(0);
            }}
          />
        </>
      ) : null}

      {/* ── Rows: cosmetics ── */}
      {econView === 'cosmetics' && !econLoading ? (
        <>
          {econCosmetics.length === 0 ? (
            <EmptyState
              title="NO COSMETIC LEDGER ROWS MATCH"
              hint="Shop skin buys, Elite Pass unlocks and season-pass claims land here."
            />
          ) : (
            econCosmetics.map((p, i) => {
              const itemType = str(p['itemType'], '—');
              const chips = num(p['amountChips']);
              return (
                <Panel key={`cos-${i}`} style={{ gap: 4 }}>
                  <Row left={<MicroLabel>When</MicroLabel>} right={<Text style={styles.guideDim}>{fmtWhen(str(p['createdAt'], ''))}</Text>} />
                  <Row left={<MicroLabel>Player</MicroLabel>} right={<Text style={styles.monVal}>{`${pickStr(p, ['userTag'], '—')} ${str(p['playerName'], '')}`}</Text>} />
                  <Row left={<MicroLabel>Type</MicroLabel>} right={<ChipBadge label={itemType} tone={COS_TYPE_TONE[itemType] ?? 'muted'} />} />
                  <Row left={<MicroLabel>Item</MicroLabel>} right={<Text style={styles.monVal} numberOfLines={1}>{str(p['itemId'], '—')}</Text>} />
                  <Row
                    left={<MicroLabel>Chips</MicroLabel>}
                    right={
                      <Text style={[styles.monVal, { color: chips < 0 ? theme.danger : chips > 0 ? theme.success : theme.mutedForeground }]}>
                        {chips === 0 ? '—' : `${chips > 0 ? '+' : ''}${chips.toLocaleString('en-IN')}`}
                      </Text>
                    }
                  />
                </Panel>
              );
            })
          )}
          <PagFooter
            page={Math.floor(econOffset / econPageSize) + 1}
            pageSize={econPageSize}
            total={econTotal}
            onPage={(pg) => setEconOffset((pg - 1) * econPageSize)}
            onPageSize={(n) => {
              setEconPageSize(n);
              setEconOffset(0);
            }}
          />
        </>
      ) : null}

      {/* ── Player dossier (view=player): Pass & Tickets + Cyber Pass + Daily Claims ── */}
      {econView === 'player' ? (
        <>
          <Panel style={{ gap: 8 }}>
            <MicroLabel>Cyber Pass support (Season Pass dossier — separate from the ad-free Time Pass)</MicroLabel>
            <TextInput
              style={styles.input}
              placeholder="player tag e.g. VM-xxxxxx"
              placeholderTextColor="#475569"
              value={dossierTag}
              onChangeText={setDossierTag}
              autoCapitalize="none"
              autoCorrect={false}
              onSubmitEditing={() => void loadDossier()}
            />
            <GoldButton
              label={dossierBusy ? '…' : 'LOAD DOSSIER'}
              disabled={dossierBusy || !dossierTag.trim()}
              onPress={() => void loadDossier()}
              small
            />
          </Panel>

          {dossier && dossierPlayer ? (
            <>
              {/* Pass & Tickets (web players/pass-tickets.tsx) */}
              <Panel style={{ gap: 8 }}>
                <MicroLabel>Pass & Tickets</MicroLabel>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Stat
                    label="AD-FREE PASS"
                    value={
                      boolOf(dossierPlayer, 'passActive') && optStr(dossierPlayer, 'adFreeUntil')
                        ? fmtDaysLeft(str(dossierPlayer['adFreeUntil']))
                        : 'None'
                    }
                  />
                  <Stat
                    label="AD WINDOW"
                    value={
                      boolOf(dossierPlayer, 'windowActive') && optStr(dossierPlayer, 'adUnlockUntil')
                        ? fmtDaysLeft(str(dossierPlayer['adUnlockUntil']))
                        : 'Closed'
                    }
                  />
                  <Stat label="TICKETS" value={String(num(dossierPlayer['tickets']))} />
                </View>

                {/* Grant pass — plan chips from status.plans */}
                <MicroLabel>Grant pass (SKU)</MicroLabel>
                <View style={styles.chipRow}>
                  {econPlans.map((pl, i) => {
                    const sku = pickStr(pl, ['sku'], `plan-${i}`);
                    return (
                      <Pressable
                        key={sku}
                        onPress={() => {
                          haptic('tickOn');
                          playSfx('click');
                          setGrantSku(sku);
                        }}
                        style={[styles.chipItem, grantSku === sku && styles.chipItemActive]}
                      >
                        <Text style={[styles.chipText, grantSku === sku && styles.chipTextActive]}>
                          {`${pickStr(pl, ['label'], sku)} (+${num(pl['tickets'])} 🎟)`}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <GoldButton
                    label={econBusy ? '…' : 'GRANT'}
                    disabled={econBusy || !grantSku}
                    onPress={() =>
                      void econAction({ action: 'grant_pass', userTag: str(dossierPlayer['userTag'], ''), sku: grantSku }, `Pass ${grantSku} granted.`).then(
                        (ok) => {
                          if (ok) void loadDossier(str(dossierPlayer['userTag'], ''));
                        },
                      )
                    }
                    small
                    style={styles.actionBtn}
                  />
                  {boolOf(dossierPlayer, 'passActive') ? (
                    <DangerButton
                      label="REVOKE"
                      onPress={() =>
                        ask({
                          title: 'REVOKE PASS',
                          body: `Revoke the ad-free pass for ${str(dossierPlayer['userTag'], '?')}? adFreeUntil is cleared immediately; tickets are NOT removed and order history is preserved.`,
                          danger: true,
                          confirmLabel: 'REVOKE',
                          run: async () => {
                            const ok = await econAction(
                              { action: 'revoke_pass', userTag: str(dossierPlayer['userTag'], '') },
                              'Pass revoked.',
                            );
                            if (ok) await loadDossier(str(dossierPlayer['userTag'], ''));
                          },
                        })
                      }
                      small
                      style={styles.actionBtn}
                    />
                  ) : null}
                  {boolOf(dossierPlayer, 'windowActive') ? (
                    <AdminGhostButton
                      label="CLEAR WINDOW"
                      disabled={econBusy}
                      onPress={() =>
                        void econAction({ action: 'clear_ad_unlock', userTag: str(dossierPlayer['userTag'], '') }, 'Ad window cleared.').then((ok) => {
                          if (ok) void loadDossier(str(dossierPlayer['userTag'], ''));
                        })
                      }
                      small
                      style={styles.actionBtn}
                    />
                  ) : null}
                </View>

                {/* ± Tickets */}
                <Row
                  left={
                    <TextInput
                      style={[styles.pageInput, { width: 90 }]}
                      value={ticketDelta}
                      onChangeText={setTicketDelta}
                      placeholder="+10 / -5"
                      placeholderTextColor="#475569"
                      keyboardType="numbers-and-punctuation"
                    />
                  }
                  right={
                    <GoldButton
                      label={econBusy ? '…' : 'APPLY TICKETS'}
                      disabled={econBusy || !ticketDelta.trim()}
                      onPress={() => {
                        const delta = Math.trunc(Number(ticketDelta));
                        if (!Number.isFinite(delta) || delta === 0) {
                          setActionErr('Enter a non-zero integer delta.');
                          return;
                        }
                        void econAction(
                          { action: 'set_tickets', userTag: str(dossierPlayer['userTag'], ''), delta },
                          `Tickets ${delta > 0 ? '+' : ''}${delta} applied.`,
                        ).then((ok) => {
                          if (ok) {
                            setTicketDelta('');
                            void loadDossier(str(dossierPlayer['userTag'], ''));
                          }
                        });
                      }}
                      small
                    />
                  }
                />
                <Text style={styles.guideDim}>Ticket adjustments ledger as admin_grant / admin_revoke.</Text>

                {/* Order + ledger mini history */}
                {(objList(dossier, 'orders').length > 0 || objList(dossier, 'ledger').length > 0) && (
                  <ScrollView style={{ maxHeight: 160 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                    <View style={{ gap: 4 }}>
                      {objList(dossier, 'orders').map((o, i) => (
                        <Row
                          key={`po-${i}`}
                          left={<Text style={styles.guideDim}>{`${str(o['store'], '—')} · ${str(o['sku'], '—')} (${num(o['durationDays'])}d)`}</Text>}
                          right={<Text style={styles.guideDim}>{`+${num(o['ticketsGranted'])}🎟 · ${fmtWhen(str(o['createdAt'], ''))}`}</Text>}
                        />
                      ))}
                      {objList(dossier, 'ledger').map((l, i) => {
                        const delta = num(l['delta']);
                        return (
                          <Row
                            key={`pl-${i}`}
                            left={<Text style={[styles.guideDim, { color: delta > 0 ? theme.success : theme.danger }]}>{`${delta > 0 ? '+' : ''}${delta} tickets`}</Text>}
                            right={<Text style={styles.guideDim}>{`${str(l['reason'], '—')} · ${fmtWhen(str(l['createdAt'], ''))}`}</Text>}
                          />
                        );
                      })}
                    </View>
                  </ScrollView>
                )}
              </Panel>

              {/* Cyber Pass dossier readout + actions */}
              {dossierCyber ? (
                <Panel style={{ gap: 8 }}>
                  <MicroLabel>Cyber Pass dossier</MicroLabel>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    <MiniBadge label={boolOf(dossierCyber, 'hasElitePass') ? '👑 Elite' : 'Free pass'} tone={boolOf(dossierCyber, 'hasElitePass') ? 'amber' : 'muted'} />
                    <MiniBadge label={`Tier ${num(dossierCyber['tier'])}/20`} tone="info" />
                    <MiniBadge label={`${num(dossierCyber['passXp']).toLocaleString('en-IN')} Pass XP`} tone="muted" />
                    <MiniBadge
                      label={`Today ${effCyberToday.toLocaleString('en-IN')}/1,500 · day ${optStr(dossierCyber, 'passXpDate') ?? '—'}`}
                      tone={boolOf(dossierCyber, 'isCappedToday') ? 'amber' : 'muted'}
                    />
                    <MiniBadge
                      label={`claimed F:${claimedFreeTxt} / E:${claimedEliteTxt}`}
                      tone="muted"
                    />
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    {!boolOf(dossierCyber, 'hasElitePass') ? (
                      <GoldButton
                        label={econBusy ? '…' : 'COMP ELITE PASS'}
                        disabled={econBusy}
                        onPress={() =>
                          void cyberAction({ action: 'cyber_grant_elite', userTag: str(dossierPlayer['userTag'], '') }, 'Elite Pass granted.')
                        }
                        small
                        style={styles.actionBtn}
                      />
                    ) : null}
                    <Row
                      left={
                        <TextInput
                          style={[styles.pageInput, { width: 100 }]}
                          value={cyberXp}
                          onChangeText={(t) => setCyberXp(t.replace(/[^0-9]/g, ''))}
                          placeholder="Set Pass XP"
                          placeholderTextColor="#475569"
                          keyboardType="number-pad"
                        />
                      }
                      right={
                        <GoldButton
                          label="SET XP"
                          disabled={econBusy || cyberXp === ''}
                          onPress={() =>
                            void cyberAction(
                              { action: 'cyber_set_xp', userTag: str(dossierPlayer['userTag'], ''), xp: Number(cyberXp) },
                              'Pass XP updated.',
                            )
                          }
                          small
                        />
                      }
                    />
                  </View>
                  <Row
                    left={
                      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                        <ChipSelect
                          options={[
                            { value: 'free', label: 'free' },
                            { value: 'elite', label: 'elite' },
                          ]}
                          value={unclaimTrack}
                          onChange={(v) => setUnclaimTrack(v === 'elite' ? 'elite' : 'free')}
                        />
                        <TextInput
                          style={[styles.pageInput, { width: 44 }]}
                          value={unclaimTier}
                          onChangeText={(t) => setUnclaimTier(t.replace(/[^0-9]/g, ''))}
                          keyboardType="number-pad"
                        />
                      </View>
                    }
                    right={
                      <DangerButton
                        label="UNCLAIM TIER"
                        disabled={econBusy}
                        onPress={() =>
                          ask({
                            title: 'UNCLAIM TIER',
                            body: `Re-open ${unclaimTrack} tier ${unclaimTier || '1'} for ${str(dossierPlayer['userTag'], '?')}? Already-granted chips/cosmetics are NOT clawed back.`,
                            danger: true,
                            confirmLabel: 'UNCLAIM',
                            run: () =>
                              cyberAction(
                                {
                                  action: 'cyber_unclaim',
                                  userTag: str(dossierPlayer['userTag'], ''),
                                  tier: Number(unclaimTier || '1'),
                                  track: unclaimTrack,
                                },
                                'Tier unclaimed.',
                              ),
                          })
                        }
                        small
                      />
                    }
                  />
                  <Text style={styles.guideDim}>Tier 1-20 · track free/elite. Re-opening a claim does not claw back granted rewards.</Text>
                </Panel>
              ) : null}

              {/* Daily Claims support */}
              {dossierClaims ? (
                <Panel style={{ gap: 8 }}>
                  <MicroLabel>Daily Claims support (streak / claim day / freeze fixes — chips are NOT touched)</MicroLabel>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    <MiniBadge label={`Streak: ${num(dossierClaims['dailyStreak'])}d`} tone="green" />
                    <MiniBadge label={`Last daily: ${optStr(dossierClaims, 'lastDailyClaim') ?? 'never'}`} tone="muted" />
                    <MiniBadge label={`Freezes: ${num(dossierClaims['streakFreezes'])}/3`} tone="info" />
                    <MiniBadge
                      label={`Hourly: ${optStr(dossierClaims, 'lastHourlyClaim') ? `${str(dossierClaims['lastHourlyClaim']).slice(0, 16).replace('T', ' ')}Z` : 'never'}`}
                      tone="muted"
                    />
                  </View>
                  {subArr(dossierClaims, 'recentDaily').length > 0 ? (
                    <ScrollView style={{ maxHeight: 120 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
                      <View style={styles.guideBox}>
                        <MicroLabel>Recent daily claims</MicroLabel>
                        {subArr(dossierClaims, 'recentDaily').slice(0, 5).map((r, i) => (
                          <Row
                            key={`rd-${i}`}
                            left={<Text style={styles.guideDim}>{`${pickStr(r, ['day'], '—')} · streak ${num(r['streak'])}`}</Text>}
                            right={<Text style={[styles.guideDim, { color: theme.success }]}>{`+${num(r['reward']).toLocaleString('en-IN')}c`}</Text>}
                          />
                        ))}
                      </View>
                    </ScrollView>
                  ) : null}
                  <Row
                    left={
                      <TextInput
                        style={[styles.pageInput, { width: 120 }]}
                        value={claimsStreak}
                        onChangeText={(t) => setClaimsStreak(t.replace(/[^0-9]/g, ''))}
                        placeholder="streak 0-365"
                        placeholderTextColor="#475569"
                        keyboardType="number-pad"
                      />
                    }
                    right={
                      <GoldButton
                        label="SET STREAK"
                        disabled={econBusy || claimsStreak === ''}
                        onPress={() =>
                          void cyberAction(
                            { action: 'claims_set_streak', userTag: str(dossierPlayer['userTag'], ''), streak: Number(claimsStreak) },
                            'Streak updated.',
                          )
                        }
                        small
                      />
                    }
                  />
                  <Row
                    left={
                      <TextInput
                        style={[styles.pageInput, { width: 170 }]}
                        value={claimsDate}
                        onChangeText={setClaimsDate}
                        placeholder="YYYY-MM-DD | today | clear"
                        placeholderTextColor="#475569"
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    }
                    right={
                      <GoldButton
                        label="SET CLAIM DAY"
                        disabled={econBusy || !claimsDate.trim()}
                        onPress={() =>
                          void cyberAction(
                            { action: 'claims_set_last_daily', userTag: str(dossierPlayer['userTag'], ''), date: claimsDate.trim() },
                            'Claim day updated.',
                          )
                        }
                        small
                      />
                    }
                  />
                  <Row
                    left={
                      <TextInput
                        style={[styles.pageInput, { width: 120 }]}
                        value={claimsFreezes}
                        onChangeText={(t) => setClaimsFreezes(t.replace(/[^0-9]/g, ''))}
                        placeholder="freezes 0-3"
                        placeholderTextColor="#475569"
                        keyboardType="number-pad"
                      />
                    }
                    right={
                      <GoldButton
                        label="SET FREEZES"
                        disabled={econBusy || claimsFreezes === ''}
                        onPress={() =>
                          void cyberAction(
                            { action: 'claims_set_freezes', userTag: str(dossierPlayer['userTag'], ''), count: Number(claimsFreezes) },
                            'Freezes updated.',
                          )
                        }
                        small
                      />
                    }
                  />
                </Panel>
              ) : null}
            </>
          ) : (
            <EmptyState title="NO DOSSIER LOADED" hint="Enter a player tag above and tap LOAD DOSSIER." />
          )}
        </>
      ) : null}
    </>
  );

  // ── AUDIT renderer ──
  const renderAudit = () => (
    <>
      <Row
        left={<MicroLabel>Audit Log</MicroLabel>}
        right={<Text style={styles.monitorMeta}>{`(${auditTotal.toLocaleString()} entries)`}</Text>}
      />
      <ChipSelect
        options={AUDIT_ACTIONS}
        value={auditAction}
        onChange={(v) => {
          setAuditAction(v);
          setAuditOffset(0);
        }}
      />
      <GhostButton label="REFRESH" onPress={() => setReloadTick((t) => t + 1)} style={styles.retryBtn} />

      {auditErr ? <Text style={styles.error}>{auditErr}</Text> : null}
      {auditLoading ? <Loading label="LOADING…" /> : null}

      {!auditLoading && !auditErr && auditLogs.length === 0 ? (
        <EmptyState title="NO AUDIT ENTRIES" hint="Admin actions will appear here automatically." />
      ) : null}

      {auditLogs.map((l, i) => (
        <Panel key={pickStr(l, ['id'], `audit-${i}`)} style={{ gap: 4 }}>
          <Row left={<MicroLabel>When</MicroLabel>} right={<Text style={styles.guideDim}>{fmtWhen(str(l['createdAt'], ''))}</Text>} />
          <Row left={<MicroLabel>Admin</MicroLabel>} right={<Text style={styles.monVal}>{str(l['adminTag'], '—')}</Text>} />
          <Row left={<MicroLabel>Action</MicroLabel>} right={<AuditActionBadge action={str(l['action'], '—')} />} />
          <Row
            left={<MicroLabel>Target</MicroLabel>}
            right={
              <Text style={styles.monVal} numberOfLines={2}>
                {`${optStr(l, 'targetType') ? `${str(l['targetType'])}: ` : ''}${optStr(l, 'targetId') ?? '—'}`}
              </Text>
            }
          />
          {summarizeDetails(l['details'] as Record<string, unknown> | null).length > 0 ? (
            <Row
              left={<MicroLabel>Details</MicroLabel>}
              right={
                <Text style={styles.guideDim} numberOfLines={4}>
                  {summarizeDetails(l['details'] as Record<string, unknown> | null)}
                </Text>
              }
            />
          ) : null}
        </Panel>
      ))}

      <PagFooter
        page={Math.floor(auditOffset / auditPageSize) + 1}
        pageSize={auditPageSize}
        total={auditTotal}
        onPage={(pg) => setAuditOffset((pg - 1) * auditPageSize)}
        onPageSize={(n) => {
          setAuditPageSize(n);
          setAuditOffset(0);
        }}
      />
    </>
  );

  // ── GUIDE renderer ──
  const renderGuide = () => (
    <>
      <Row
        left={<View />}
        right={
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <GhostButton
              label="EXPAND ALL"
              onPress={() => setGuideOpen(new Set(GUIDE_SECTIONS.map((s) => s.id)))}
              style={styles.actionBtn}
            />
            <GhostButton label="COLLAPSE ALL" onPress={() => setGuideOpen(new Set())} style={styles.actionBtn} />
          </View>
        }
      />
      <MicroLabel>Admin Operations Guide — reference manual for all admin tasks (static, no server requests)</MicroLabel>
      <ScrollView style={{ maxHeight: 520 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
        <View style={{ gap: 8 }}>
          {GUIDE_SECTIONS.map((section) => {
            const isOpen = guideOpen.has(section.id);
            return (
              <Panel key={section.id} style={{ gap: 8 }}>
                <Pressable
                  onPress={() => toggleGuide(section.id)}
                  style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8 }, pressed && { opacity: 0.8 }]}
                >
                  <Text style={[styles.chipText, { flex: 1 }]}>{section.title}</Text>
                  <Text style={styles.moreChevron}>{isOpen ? '▾' : '▸'}</Text>
                </Pressable>
                {isOpen ? (
                  <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: 8 }}>
                    {section.blocks.map((b, i) => (
                      <GuideBlockView key={i} block={b} />
                    ))}
                  </View>
                ) : null}
              </Panel>
            );
          })}
        </View>
      </ScrollView>
      <Row
        left={<Text style={styles.guideDim}>NaagMoney Admin v1.0</Text>}
        right={<Text style={styles.guideDim}>{`${GUIDE_SECTIONS.length} sections · static content`}</Text>}
      />
    </>
  );

  // ── CONFIG renderer ──
  const configCats = new Set(configItems.map((it) => str(it['category'], 'other'))).size;
  const renderConfig = () => (
    <>
      <Row
        left={<MicroLabel>Game Config Admin</MicroLabel>}
        right={
          <View style={[styles.miniBadge, { backgroundColor: withAlpha(theme.success, 0x24) }]}>
            <Text style={[styles.miniBadgeText, { color: theme.success }]}>LIVE</Text>
          </View>
        }
      />
      <Text style={styles.guideDim}>
        {`${configItems.length} config items across ${configCats} categories. Edit the JSON below (key → value), then SAVE — only changed values are sent.`}
      </Text>

      {configLoading ? <Loading label="LOADING CONFIG…" /> : null}

      {!configLoading ? (
        <>
          <TextInput
            style={[styles.input, styles.configEditor]}
            value={configText}
            onChangeText={setConfigText}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <GoldButton
              label={configBusy ? '…' : 'SAVE ALL CHANGES'}
              disabled={configBusy}
              onPress={() => void saveConfig()}
              style={{ flex: 1 }}
            />
            <DangerButton
              label="RESET TO DEFAULTS"
              onPress={() => seedConfig()}
              style={styles.actionBtn}
            />
          </View>
          <Text style={styles.guideDim}>
            PUT /api/admin/config {'{ updates: [{ key, value }] }'} · POST /api/admin/config/seed (no body)
          </Text>

          {/* Read-only reference (label / key / type / current value) */}
          <MicroLabel>Reference</MicroLabel>
          <ScrollView style={{ maxHeight: 260 }} nestedScrollEnabled showsVerticalScrollIndicator={false}>
            <View style={{ gap: 4 }}>
              {configItems.map((it, i) => {
                const key = str(it['key'], `item-${i}`);
                return (
                  <Row
                    key={key}
                    left={
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.guideText} numberOfLines={1}>
                          {str(it['label'], key)}
                        </Text>
                        <Text style={styles.guideDim} numberOfLines={1}>
                          {`${key} · ${str(it['type'], 'string')} · ${str(it['category'], '—')}`}
                        </Text>
                      </View>
                    }
                    right={
                      <Text style={styles.monVal} numberOfLines={2}>
                        {valueText(key, it['value'])}
                      </Text>
                    }
                  />
                );
              })}
            </View>
          </ScrollView>
        </>
      ) : null}
    </>
  );

  // ── MONITOR renderer (existing — web monitor-tab.tsx structure) ──
  const monWeb = subObj(monitor, 'web');
  const monGame = subObj(monitor, 'gameServer');
  const monDb = subObj(monitor, 'database');
  const monRegions = monitor ? objList(monitor, 'regions') : [];
  const monArenas = monitor ? objList(monitor, 'activeArenas') : [];
  const monTotalArenas = monitor ? num(monitor['totalArenas'], 0) : 0;
  const onlineRegions = monRegions.filter((r) => r['status'] === 'online').length;
  const offlineRegions = monRegions.filter((r) => r['status'] === 'offline').length;

  const renderMonitor = () =>
    monitor === null ? (
      <EmptyState title="NO MONITOR DATA" hint="Failed to load monitoring data." />
    ) : (
      <>
        <Row
          left={<MicroLabel>Live infrastructure monitor</MicroLabel>}
          right={
            <Text style={styles.monitorMeta} numberOfLines={1}>
              {`Auto-refresh: 5s  •  Last: ${lastMonitor ? new Date(lastMonitor).toLocaleTimeString() : '—'}`}
            </Text>
          }
        />

        {/* Infrastructure status — Web Server / Game Server / Database */}
        <Panel style={{ gap: 8 }}>
          <Row
            left={<MicroLabel>Web Server</MicroLabel>}
            right={<StatusBadge status={str(monWeb?.['status'], 'offline')} />}
          />
          <Row
            left={<Text style={styles.monLabel}>Uptime</Text>}
            right={<Text style={styles.monVal}>{formatUptime(num(monWeb?.['uptime']))}</Text>}
          />
          <Row
            left={<Text style={styles.monLabel}>Memory</Text>}
            right={<Text style={styles.monVal}>{`${num(monWeb?.['memoryMB']).toLocaleString()} MB`}</Text>}
          />
          <Row
            left={<Text style={styles.monLabel}>API Latency</Text>}
            right={<Text style={styles.monVal}>{`${num(monWeb?.['responseTimeMs'])} ms`}</Text>}
          />
        </Panel>

        <Panel style={{ gap: 8 }}>
          <Row
            left={<MicroLabel>Game Server</MicroLabel>}
            right={<StatusBadge status={str(monGame?.['status'], 'offline')} />}
          />
          <Row
            left={<Text style={styles.monLabel}>Arenas</Text>}
            right={<Text style={styles.monVal}>{num(monGame?.['arenas']).toLocaleString()}</Text>}
          />
          <Row
            left={<Text style={styles.monLabel}>Players</Text>}
            right={<Text style={styles.monValSuccess}>{num(monGame?.['players']).toLocaleString()}</Text>}
          />
          <Row left={<Text style={styles.monLabel}>Tick Rate</Text>} right={<Text style={styles.monVal}>60 Hz</Text>} />
        </Panel>

        <Panel style={{ gap: 8 }}>
          <Row
            left={<MicroLabel>Database</MicroLabel>}
            right={<StatusBadge status={str(monDb?.['status'], 'offline')} />}
          />
          <Row
            left={<Text style={styles.monLabel}>Total Players</Text>}
            right={<Text style={styles.monVal}>{num(monDb?.['players']).toLocaleString()}</Text>}
          />
          <Row
            left={<Text style={styles.monLabel}>Pending Results</Text>}
            right={<Text style={styles.monVal}>{num(monDb?.['pendingResults']).toLocaleString()}</Text>}
          />
          <Row
            left={<Text style={styles.monLabel}>Matches Today</Text>}
            right={<Text style={styles.monVal}>{num(monDb?.['matchesToday']).toLocaleString()}</Text>}
          />
        </Panel>

        {/* Player activity metrics (last 24h + active arenas) */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat label="NEW PLAYERS (24H)" value={num(monDb?.['newPlayersToday']).toLocaleString()} />
          <Stat label="EXTRACTIONS (24H)" value={num(monDb?.['extractionsToday']).toLocaleString()} />
          <Stat label="DEATHS (24H)" value={num(monDb?.['deathsToday']).toLocaleString()} />
          <Stat label="ACTIVE ARENAS" value={`${monArenas.length}/${monTotalArenas}`} />
        </View>

        {/* Regional server status */}
        <Panel style={{ gap: 8 }}>
          <Row
            left={<MicroLabel>Regional servers</MicroLabel>}
            right={<Text style={styles.monitorMeta}>{`${onlineRegions} online, ${offlineRegions} offline`}</Text>}
          />
          {monRegions.map((r, i) => (
            <Row
              key={`${pickStr(r, ['region'], `REGION ${i + 1}`)}-${i}`}
              left={
                <Text style={styles.monRegion}>
                  {pickStr(r, ['region'], `REGION ${i + 1}`).toUpperCase()}
                </Text>
              }
              right={<StatusBadge status={str(r['status'], 'offline')} />}
            />
          ))}
        </Panel>

        {/* Active arenas (only when any have players) */}
        {monArenas.length > 0 ? (
          <Panel style={{ gap: 8 }}>
            <MicroLabel>Active arena instances</MicroLabel>
            {monArenas.slice(0, 20).map((a, i) => {
              const arenaId = pickStr(a, ['arenaId', 'id', 'arena'], `ARENA ${i + 1}`);
              const up = num(a['players'], 0);
              const max = num(a['maxPlayers'], 0);
              const pct = max > 0 ? Math.min(100, Math.max(0, (up / max) * 100)) : 0;
              return (
                <Row
                  key={`${arenaId}-${i}`}
                  left={
                    <Text style={styles.monRegion} numberOfLines={1}>
                      {arenaId}
                    </Text>
                  }
                  right={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={styles.arenaTrack}>
                        <View style={[styles.arenaFill, { width: `${pct}%` as DimensionValue }]} />
                      </View>
                      <Text style={styles.monVal}>{`${up}/${max}`}</Text>
                    </View>
                  }
                />
              );
            })}
          </Panel>
        ) : null}

        {/* Resource usage */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Stat label="WEB MEMORY" value={`${num(monWeb?.['memoryMB']).toLocaleString()} MB`} />
          <Stat label="API RESPONSE" value={`${num(monWeb?.['responseTimeMs'])} ms`} />
        </View>
      </>
    );

  // ── PLAYERS renderer (existing + byte-exact bodies) ──
  const renderPlayers = () => (
    <>
      <Panel style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="Search by name, tag, or email…"
            placeholderTextColor="#475569"
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
            onSubmitEditing={() => {
              setPage(1);
              setReloadTick((t) => t + 1);
            }}
          />
          <GhostButton
            label="SEARCH"
            onPress={() => {
              setPage(1);
              setReloadTick((t) => t + 1);
            }}
          />
        </View>
        {/* Banned-only filter — web player-list.tsx "Banned Only" switch */}
        <Row
          left={<MicroLabel>Banned Only</MicroLabel>}
          right={
            <Switch
              value={showBannedOnly}
              onValueChange={(v) => {
                haptic('tickOn');
                playSfx('click');
                setShowBannedOnly(v);
                setPage(1);
              }}
              trackColor={{ false: theme.border, true: theme.danger }}
              thumbColor="#FFFFFF"
              ios_backgroundColor={theme.border}
            />
          }
        />
        <MicroLabel>TAP A PLAYER ROW TO OPEN THE FULL DOSSIER</MicroLabel>
      </Panel>

      {players.length === 0 && !error ? (
        <EmptyState title="NO PLAYERS FOUND" hint="Try a different search query." />
      ) : null}

      {players.map((p, i) => {
        const tag = str(p.userTag, `player-${i + 1}`);
        const rowTag = typeof p.userTag === 'string' ? p.userTag : '';
        const clan = typeof p.clanTag === 'string' && p.clanTag.length > 0 ? p.clanTag : null;
        const lastSeen =
          typeof p.lastSeenAt === 'string' && p.lastSeenAt.length > 0 ? timeAgo(p.lastSeenAt) : '—';
        const auth = authBadgeInfo(p);
        return (
          <Pressable
            key={`${tag}-${i}`}
            onPress={() => {
              if (!rowTag) return;
              haptic('tickOn');
              playSfx('click');
              setInspectTag(rowTag);
            }}
          >
            <Panel style={{ gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {/* Country flag (web player-list avatar fallback) */}
                <Text style={styles.rowFlag}>
                  {countryFlag(typeof p.country === 'string' ? p.country : '')}
                </Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={styles.pName} numberOfLines={1}>
                      {str(p.name, tag)}
                    </Text>
                    <Text style={styles.pTag}>{`#${tag}`}</Text>
                    {clan ? <Text style={styles.clanTag}>{`[${clan}]`}</Text> : null}
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 3, flexWrap: 'wrap' }}>
                    <Text style={styles.chipVal}>{chipShort(num(p.bankedChips))}</Text>
                    <Text style={styles.rowMeta}>{`Lvl ${num(p.level)}`}</Text>
                    <Text style={styles.rowMetaDim}>{lastSeen}</Text>
                  </View>
                </View>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    flexWrap: 'wrap',
                    justifyContent: 'flex-end',
                    maxWidth: 132,
                  }}
                >
                  <MiniBadge label={auth.label} tone={auth.tone} />
                  {p.hasPin === true ? <MiniBadge label="PIN" tone="info" /> : null}
                  {p.banned === true ? (
                    <ChipBadge label="BANNED" tone="red" />
                  ) : (
                    <ChipBadge label="ACTIVE" tone="green" />
                  )}
                </View>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <GhostButton
                    label="+10K CHIPS"
                    onPress={() => setPending({ kind: 'chips', p })}
                    style={styles.actionBtn}
                  />
                  <GhostButton
                    label="-10K CHIPS"
                    onPress={() => setPending({ kind: 'remove', p })}
                    style={styles.actionBtn}
                  />
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {p.banned === true ? (
                    <GhostButton
                      label="UNBAN"
                      onPress={() => setPending({ kind: 'ban', p })}
                      style={styles.actionBtn}
                    />
                  ) : (
                    <DangerButton label="BAN" onPress={() => setPending({ kind: 'ban', p })} style={styles.actionBtn} />
                  )}
                </View>
              </View>
            </Panel>
          </Pressable>
        );
      })}

      {/* Pagination footer — Gmail-style, port of web ui/pagination.tsx */}
      <PagFooter
        page={page}
        pageSize={pageSize}
        total={total}
        onPage={setPage}
        onPageSize={(n) => {
          setPageSize(n);
          setPage(1);
        }}
      />
    </>
  );

  return (
    <View style={{ gap: 14 }}>
      {/* STN-14 Section 1 — Admin Dashboard header: emerald Shield tile + title block */}
      <View style={styles.adminHeaderRow}>
        <View style={styles.adminHeaderTile}>
          <ShieldIcon size={18} color="#34D399" />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.adminTitle}>Admin Dashboard</Text>
          <Text style={styles.adminSubtitle}>Manage your game server</Text>
        </View>
      </View>

      {/* Tab bar — STN-14: wrapping chip row, no horizontal scroll on mobile */}
      <View style={styles.tabWrap}>
        {ADMIN_TABS.map((t) => (
          <Pressable
            key={t.id}
            style={[styles.tabBtn, tab === t.id && styles.tabBtnActive]}
            onPress={() => {
              if (tab !== t.id) {
                haptic('tickOn');
                playSfx('click');
                setTab(t.id);
                clearFeedback();
              }
            }}
          >
            <Text style={[styles.tabText, tab === t.id && styles.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      {error && (tab === 'players' || isAnalytics || isMonitorTab) ? (
        <View style={{ gap: 8 }}>
          <Text style={styles.error}>{error}</Text>
          <GhostButton
            label="RETRY"
            onPress={() => setReloadTick((t) => t + 1)}
            style={styles.retryBtn}
          />
        </View>
      ) : null}
      {actionOk ? <Text style={styles.ok}>{actionOk}</Text> : null}
      {actionErr && !pending ? <Text style={styles.error}>{actionErr}</Text> : null}

      {loading && (tab === 'players' || isAnalytics || isMonitorTab) ? <Loading label="LOADING…" /> : null}

      {tab === 'overview' ? renderOverview() : null}
      {isAnalytics && !loading ? renderAnalytics() : null}
      {!loading && tab === 'monitor' ? renderMonitor() : null}
      {tab === 'clips' ? renderClips() : null}
      {tab === 'players' && !loading ? renderPlayers() : null}
      {tab === 'clans' ? renderClans() : null}
      {tab === 'economy' ? renderEconomy() : null}
      {tab === 'audit' ? renderAudit() : null}
      {tab === 'guide' ? renderGuide() : null}
      {tab === 'config' ? renderConfig() : null}

      {/* Player Inspector — full dossier + moderation actions (admin-only gate inside) */}
      <PlayerInspectorModal
        visible={inspectTag !== null}
        userTag={inspectTag}
        onClose={() => setInspectTag(null)}
        onChanged={() => setReloadTick((t) => t + 1)}
      />

      {/* Player action confirm modal — every player moderation action goes through here */}
      <Modal visible={pending !== null} transparent animationType="fade" onRequestClose={() => setPending(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {pending && pending.kind === 'chips'
                ? 'CONFIRM CHIP GRANT'
                : pending && pending.kind === 'remove'
                  ? 'CONFIRM CHIP REMOVE'
                  : pending && pending.p.banned === true
                    ? 'CONFIRM UNBAN'
                    : 'CONFIRM BAN'}
            </Text>
            {pending && (pending.kind === 'chips' || pending.kind === 'remove') ? (
              <View style={{ width: '100%' }}>
                <MicroLabel style={{ marginBottom: 6 }}>CHIP AMOUNT</MicroLabel>
                <TextInput
                  value={chipAmount}
                  onChangeText={(t) => setChipAmount(t.replace(/[^0-9]/g, ''))}
                  keyboardType="number-pad"
                  placeholder="e.g. 10000"
                  placeholderTextColor="#475569"
                  style={styles.amountInput}
                />
                <Text style={styles.modalBody}>
                  {pending.kind === 'remove'
                    ? `Remove ${chipAmount || '0'} chips from ${str(pending.p.name, str(pending.p.userTag))} (${str(pending.p.userTag, '?')})?`
                    : `Grant ${chipAmount || '0'} chips to ${str(pending.p.name, str(pending.p.userTag))} (${str(pending.p.userTag, '?')})?`}
                </Text>
              </View>
            ) : pending ? (
              <Text style={styles.modalBody}>
                {`${pending.p.banned === true ? 'Unban' : 'Ban'} ${str(pending.p.name, str(pending.p.userTag))} (${str(pending.p.userTag, '?')})?`}
              </Text>
            ) : null}
            {actionErr ? <Text style={styles.error}>{actionErr}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <GhostButton label="CANCEL" onPress={() => setPending(null)} style={{ flex: 1 }} />
              {pending && pending.kind === 'chips' ? (
                <GoldButton
                  label={actionBusy ? '…' : 'GRANT'}
                  disabled={actionBusy}
                  onPress={() => void runPlayerAction('chips', pending.p)}
                  style={{ flex: 1 }}
                />
              ) : pending && pending.kind === 'remove' ? (
                <DangerButton
                  label={actionBusy ? '…' : 'REMOVE'}
                  onPress={() => void runPlayerAction('remove', pending.p)}
                  style={{ flex: 1 }}
                />
              ) : pending ? (
                <DangerButton
                  label={actionBusy ? '…' : pending.p.banned === true ? 'UNBAN' : 'BAN'}
                  onPress={() => void runPlayerAction('ban', pending.p)}
                  style={{ flex: 1 }}
                />
              ) : null}
            </View>
          </View>
        </View>
      </Modal>

      {/* Generic confirm modal — disband / kick / clip bulk / revoke pass / cyber unclaim /
          wallet reset (type-RESET gate) / config save + seed */}
      <Modal visible={confirmAsk !== null} transparent animationType="fade" onRequestClose={() => setConfirmAsk(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{confirmAsk?.title ?? ''}</Text>
            <Text style={styles.modalBody}>{confirmAsk?.body ?? ''}</Text>
            {confirmAsk?.requireText ? (
              <TextInput
                value={confirmText}
                onChangeText={setConfirmText}
                placeholder={confirmAsk.requireText}
                placeholderTextColor="#475569"
                autoCapitalize="none"
                autoCorrect={false}
                style={styles.amountInput}
              />
            ) : null}
            {actionErr && confirmAsk ? <Text style={styles.error}>{actionErr}</Text> : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <GhostButton label="CANCEL" onPress={() => setConfirmAsk(null)} style={{ flex: 1 }} />
              {confirmAsk ? (
                confirmAsk.danger ? (
                  <DangerButton
                    label={confirmBusy ? '…' : (confirmAsk.confirmLabel ?? 'CONFIRM')}
                    disabled={confirmBusy || (confirmAsk.requireText ? confirmText !== confirmAsk.requireText : false)}
                    onPress={() => void runConfirm()}
                    style={{ flex: 1 }}
                  />
                ) : (
                  <GoldButton
                    label={confirmBusy ? '…' : (confirmAsk.confirmLabel ?? 'CONFIRM')}
                    disabled={confirmBusy || (confirmAsk.requireText ? confirmText !== confirmAsk.requireText : false)}
                    onPress={() => void runConfirm()}
                    style={{ flex: 1 }}
                  />
                )
              ) : null}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  error: { color: theme.danger, fontSize: 12 },
  ok: { color: theme.success, fontSize: 12 },
  retryBtn: { alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10 },
  // STN-14 Section 1 header — text-xl font-bold + text-sm sub, 36×36 emerald tile
  adminHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 10 },
  adminHeaderTile: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'rgba(16,185,129,0.1)', // emerald-500/10
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminTitle: { color: theme.foreground, fontSize: 20, fontWeight: '700' }, // web text-xl font-bold text-slate-100
  adminSubtitle: { color: theme.mutedForeground, fontSize: 13 }, // web text-sm text-slate-500
  // STN-14 Section 2 — wrapping chip row (no horizontal ScrollView on mobile):
  // web flex flex-wrap gap-1 rounded-lg border-slate-800 bg-slate-900/60 p-1
  tabWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 4,
  },
  // STN-14 quick actions — h-10 w-10 rounded-lg bg-emerald-500/10 icon boxes
  qaIconBox: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: 'rgba(16,185,129,0.1)', // emerald-500/10
    alignItems: 'center',
    justifyContent: 'center',
  },
  // STN-14 info cards — red / info-blue / amber tinted icon boxes
  infoIconRed: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: 'rgba(239,68,68,0.1)', // red-500/10
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoIconInfo: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: 'rgba(100,116,139,0.1)', // info (slate-500) /10
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoIconAmber: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: 'rgba(245,158,11,0.1)', // amber-500/10
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Buttons: rounded-md px-2 py-1 text-[11px] font-medium
  tabBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, minHeight: 32, justifyContent: 'center' },
  tabBtnActive: { backgroundColor: theme.emerald500 }, // web bg-emerald-500
  tabText: { color: theme.mutedForeground, fontSize: 11, fontWeight: '600' }, // web text-[11px] font-medium text-slate-400
  tabTextActive: { color: '#FFFFFF' }, // web text-white
  kvVal: { color: theme.foreground, fontWeight: '700', fontSize: 12, maxWidth: 200, textAlign: 'right' },
  monitorMeta: { color: theme.mutedForeground, fontSize: 10, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  monLabel: { color: theme.mutedForeground, fontSize: 11 },
  monVal: { color: theme.foreground, fontWeight: '700', fontSize: 12 },
  monValSuccess: { color: theme.success, fontWeight: '800', fontSize: 12 },
  monRegion: { color: theme.foreground, fontWeight: '700', fontSize: 12, letterSpacing: 1 },
  arenaTrack: { width: 64, height: 5, borderRadius: 3, backgroundColor: theme.cardAlt, overflow: 'hidden' },
  arenaFill: { height: 5, backgroundColor: theme.success },
  input: {
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: theme.foreground,
    fontSize: 13,
  },
  configEditor: {
    height: 300,
    textAlignVertical: 'top',
    fontFamily: MONO, // Geist Mono (web font-mono parity)
    fontSize: 11,
    lineHeight: 16,
  },
  pName: { color: theme.foreground, fontWeight: '800', fontSize: 14 },
  pTag: { color: theme.mutedForeground, fontSize: 10, fontWeight: '700', fontFamily: monoFamily('700') }, // web font-mono
  clanTag: { color: theme.goldBright, fontSize: 11, fontWeight: '800', fontFamily: monoFamily('800') }, // web font-bold text-amber-400
  rowFlag: { fontSize: 20 },
  chipVal: { color: theme.goldBright, fontWeight: '800', fontSize: 11, fontFamily: monoFamily('800') }, // web font-mono
  rowMeta: { color: theme.warning, fontWeight: '700', fontSize: 11, fontFamily: monoFamily('700') }, // web font-bold
  rowMetaDim: { color: theme.mutedForeground, fontSize: 11, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  miniBadge: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, alignSelf: 'flex-start' },
  miniBadgeText: { fontSize: 9, fontWeight: '800' },
  actionBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10 },
  pageInfo: { color: theme.mutedForeground, fontSize: 11, fontFamily: monoFamily('400') }, // web font-mono text-slate-500
  pageSizeChip: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: theme.cardAlt,
  },
  pageSizeChipActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  pageSizeText: { color: theme.foreground, fontSize: 10, fontWeight: '700' },
  pageSizeTextActive: { color: theme.primaryForeground },
  pageInput: {
    width: 44,
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    color: theme.foreground,
    paddingHorizontal: 6,
    paddingVertical: 8,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  pageTotal: { color: theme.foreground, fontSize: 11, fontWeight: '700' },
  pageNavBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    backgroundColor: theme.cardAlt,
  },
  pageNavBtnDisabled: { opacity: 0.35 },
  pageNavText: { color: theme.foreground, fontSize: 11, fontWeight: '700' },
  dangerBtn: {
    borderWidth: 1,
    borderColor: theme.danger,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
    backgroundColor: theme.cardAlt,
  },
  dangerBtnText: { color: theme.danger, fontWeight: '700', fontSize: 13 },
  ghostBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: 'center',
    backgroundColor: theme.cardAlt,
  },
  ghostBtnText: { color: theme.foreground, fontWeight: '600', fontSize: 13 },
  btnDisabled: { opacity: 0.4 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: theme.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 20,
    gap: 12,
    width: '100%',
  },
  modalTitle: { color: theme.foreground, fontWeight: '800', fontSize: 16, letterSpacing: 1 },
  modalBody: { color: theme.foreground, fontSize: 13, lineHeight: 19 },
  amountInput: {
    width: '100%',
    backgroundColor: theme.cardAlt,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    color: theme.foreground,
    paddingVertical: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 10,
  },
  // Analytics cards
  metricRow: { flexDirection: 'row', gap: 8 },
  metricCard: {
    flex: 1,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radius,
    padding: 10,
    gap: 3,
  },
  metricLabel: { fontSize: 9 },
  metricValue: { color: theme.foreground, fontSize: 16, fontWeight: '900' },
  metricSub: { color: theme.mutedForeground, fontSize: 10 },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: theme.cardAlt, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  // Chip filter rows
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chipItem: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: theme.cardAlt,
  },
  chipItemActive: { backgroundColor: theme.primary, borderColor: theme.primary },
  chipText: { color: theme.foreground, fontSize: 11, fontWeight: '700' },
  chipTextActive: { color: theme.primaryForeground },
  // Clip / clan list rows
  clipRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    borderLeftWidth: 3,
    borderLeftColor: 'transparent',
  },
  clipRowSelected: { borderLeftColor: theme.primary, backgroundColor: theme.cardAlt },
  // Guide
  guideH: { color: theme.goldBright, fontWeight: '800', fontSize: 12, letterSpacing: 1 },
  guideText: { color: theme.foreground, fontSize: 12, lineHeight: 18 },
  guideDim: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16 },
  guideBox: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.cardAlt,
    padding: 10,
    gap: 6,
  },
  numBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numBadgeText: { color: theme.danger, fontSize: 10, fontWeight: '800' },
  moreChevron: { color: theme.mutedForeground, fontSize: 16 },
});

export default AdminPanel;
