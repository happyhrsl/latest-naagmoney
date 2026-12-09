'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Tickets, Crown, Wallet, AlertTriangle, Loader2, Search, X, Sparkles, Flame, Snowflake } from 'lucide-react';
import { notify, type ToastFn } from '../_panel-primitives';
import { getCosmeticById } from '@/lib/game-config';
import { fmtWhen, fmtDaysLeft } from './_format-helpers';
import { Pagination } from '@/components/ui/pagination';

// Admin Economy tab — Time Pass / Ticket control room (locked spec 2026-09-04,
// tooling added 2026-09-05, cosmetic purchase ledger added 2026-09-06, Cyber
// Pass (Season Pass) dossier + support actions added 2026-09-06).
// Read surfaces: pass orders, ticket ledger, cosmetic purchase ledger,
// per-player dossier (incl. Cyber Pass state), wallet reset status.
// Write surfaces: grant/revoke pass, ±tickets, clear ad window, comp Elite
// Pass, set Pass XP, unclaim a pass tier, claims support (streak / last
// claim day / freezes), guarded force wallet reset (server
// additionally gated by ADMIN_FORCE_WALLET_RESET=1).

interface PlanRow { sku: string; label: string; days: number; priceUsd: number; tickets: number }
interface StatusData {
  walletReset: { lastResetYear: number; currentIstYear: number; resetDue: boolean; resetEnabled: boolean };
  activePasses: number;
  totalTickets: number;
  plans: PlanRow[];
}

interface OrderRow {
  id: string; createdAt: string; userTag: string; playerName: string;
  sku: string; durationDays: number; priceUsdMicros: number; store: string;
  storeOrderId: string; ticketsGranted: number; adFreeUntilAfter: string; verifierNote: string | null;
}
interface LedgerRow {
  id: string; createdAt: string; userTag: string; playerName: string;
  delta: number; reason: string; refId: string | null;
}
interface CosRow {
  id: string; createdAt: string; userTag: string; playerName: string;
  itemId: string; itemType: string; amountChips: number;
}
interface CosByType { itemType: string; count: number; chips: number }
// Cyber Pass (Season Pass) dossier — view=player
interface CyberDossier {
  hasElitePass: boolean; passXp: number; passXpToday: number; passXpDate: string | null;
  isCappedToday: boolean; tier: number; claimedFree: number[]; claimedElite: number[];
}
interface ClaimsDossier {
  dailyStreak: number; lastDailyClaim: string | null; lastHourlyClaim: string | null;
  streakFreezes: number; bankedChips: number;
  recentDaily: { id: string; day: string; reward: number; streak: number; createdAt: string }[];
}
interface PlayerDossier {
  player: {
    id: string; name: string; userTag: string;
    adFreeUntil: string | null; adUnlockUntil: string | null; tickets: number;
    passActive: boolean; windowActive: boolean;
  };
  cyber: CyberDossier;
  claims?: ClaimsDossier;
  orders: unknown[];
  ledger: unknown[];
}

const PAGE_SIZE = 50;
const STORES = ['', 'admin', 'play', 'appstore'];
const REASONS = ['', 'pass_grant', 'admin_grant', 'admin_revoke', 'jade_corridor_join'];
const COS_TYPES = ['', 'skin', 'elite-pass', 'pass-cosmetic', 'pass-chip'];

// Friendly labels for the Purchase.itemType values written by the buy flows
// (cosmetic route, season-pass routes). Unknown values render as-is.
const COS_TYPE_META: Record<string, { label: string; tone: string }> = {
  'skin': { label: 'Shop Skin', tone: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' },
  'elite-pass': { label: 'Elite Pass', tone: 'bg-amber-500/10 text-amber-300 border-amber-500/30' },
  'pass-cosmetic': { label: 'Pass Cosmetic', tone: 'bg-bronze/10 text-bronze border-bronze/30' },
  'pass-chip': { label: 'Pass Chips', tone: 'bg-reward/10 text-reward border-reward/30' },
};

function fmtUsdMicros(m: number): string {
  return `$${(m / 1_000_000).toFixed(2)}`;
}
// fmtWhen / fmtDaysLeft are imported from ./_format-helpers (canonical).

export function EconomyTab({ onToast }: { onToast?: ToastFn }) {
  const [status, setStatus] = useState<StatusData | null>(null);
  const [section, setSection] = useState<'orders' | 'ledger' | 'cosmetics'>('orders');
  const [loading, setLoading] = useState(true);

  // filters
  const [userFilter, setUserFilter] = useState('');
  const [storeFilter, setStoreFilter] = useState('');
  const [skuFilter, setSkuFilter] = useState('');
  const [reasonFilter, setReasonFilter] = useState('');
  const [cosTypeFilter, setCosTypeFilter] = useState('');
  const [offset, setOffset] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [purchases, setPurchases] = useState<CosRow[]>([]);
  const [byType, setByType] = useState<CosByType[]>([]);
  const [total, setTotal] = useState(0);

  // guarded wallet reset
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  // Cyber Pass (Season Pass) dossier + support actions
  const [dossierTag, setDossierTag] = useState('');
  const [dossier, setDossier] = useState<PlayerDossier | null>(null);
  const [dossierBusy, setDossierBusy] = useState(false);
  const [cyberXp, setCyberXp] = useState('');
  const [unclaimTrack, setUnclaimTrack] = useState<'free' | 'elite'>('free');
  const [unclaimTier, setUnclaimTier] = useState('1');
  // Daily Claims support inputs
  const [claimsStreak, setClaimsStreak] = useState('');
  const [claimsDate, setClaimsDate] = useState('');
  const [claimsFreezes, setClaimsFreezes] = useState('');

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/economy');
      if (res.ok) setStatus(await res.json());
    } catch { /* transient */ }
  }, []);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ view: section, limit: String(pageSize), offset: String(offset) });
      if (userFilter.trim()) params.set('userTag', userFilter.trim());
      if (section === 'orders') {
        if (storeFilter) params.set('store', storeFilter);
        if (skuFilter.trim()) params.set('sku', skuFilter.trim());
      } else if (section === 'cosmetics') {
        if (cosTypeFilter) params.set('itemType', cosTypeFilter);
      } else if (reasonFilter) {
        params.set('reason', reasonFilter);
      }
      const res = await fetch(`/api/admin/economy?${params.toString()}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (section === 'orders') { setOrders(data.orders); setTotal(data.total); }
      else if (section === 'cosmetics') { setPurchases(data.purchases); setTotal(data.total); setByType(data.byType ?? []); }
      else { setLedger(data.ledger); setTotal(data.total); }
    } catch {
      notify(`Failed to load ${section}.`, 'error', onToast);
    } finally {
      setLoading(false);
    }
  }, [section, offset, userFilter, storeFilter, skuFilter, reasonFilter, cosTypeFilter]);

  useEffect(() => { void fetchStatus(); }, [fetchStatus]);
  useEffect(() => { void fetchRows(); }, [fetchRows]);

  async function loadDossier(tagOverride?: string) {
    const tag = (tagOverride ?? dossierTag).trim();
    if (!tag) return;
    setDossierBusy(true);
    try {
      const res = await fetch(`/api/admin/economy?view=player&userTag=${encodeURIComponent(tag)}`);
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || 'Player lookup failed.', 'error', onToast);
        setDossier(null);
        return;
      }
      setDossier(data as PlayerDossier);
      setDossierTag((data as PlayerDossier).player.userTag);
    } catch {
      notify('Network error during player lookup.', 'error', onToast);
    } finally {
      setDossierBusy(false);
    }
  }

  async function cyberAction(payload: Record<string, unknown>) {
    setDossierBusy(true);
    try {
      const res = await fetch('/api/admin/economy', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        notify(data.note || 'Cyber Pass updated.', 'success', onToast);
        await loadDossier(dossier?.player.userTag);
      } else {
        notify(data.error || `Action failed (HTTP ${res.status}).`, 'error', onToast);
      }
    } catch {
      notify('Network error during Cyber Pass action.', 'error', onToast);
    } finally {
      setDossierBusy(false);
    }
  }

  async function runWalletReset() {
    setResetBusy(true);
    try {
      const res = await fetch('/api/admin/economy', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'force_wallet_reset' }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        notify(`Wallet reset done — ${data.playersReset} player(s) zeroed.`, 'success', onToast);
        setResetOpen(false); setResetConfirmText('');
        void fetchStatus();
      } else {
        notify(data.error || `Reset failed (HTTP ${res.status}).`, 'error', onToast);
      }
    } catch {
      notify('Network error during wallet reset.', 'error', onToast);
    } finally {
      setResetBusy(false);
    }
  }

  const storeBadge = (s: string) => {
    const tone = s === 'admin'
      ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
      : s === 'play'
        ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
        : 'bg-info/10 text-info border-info/30';
    return <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${tone}`}>{s}</span>;
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <Tickets className="w-4 h-4 text-emerald-400" /> Economy — Time Pass &amp; Tickets
        </h3>
        <button
          type="button"
          onClick={() => { void fetchStatus(); void fetchRows(); }}
          className="p-1.5 rounded-lg border border-slate-800 text-slate-400 hover:text-slate-200"
          aria-label="Refresh"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Status strip */}
      {status && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-200">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider opacity-70 mb-1"><Crown className="w-3 h-3" /> Active Passes</div>
            <div className="font-mono font-bold text-sm">{status.activePasses}</div>
          </div>
          <div className="p-3 rounded-xl border border-reward/30 bg-reward/10 text-reward">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider opacity-70 mb-1"><Tickets className="w-3 h-3" /> Tickets in circulation</div>
            <div className="font-mono font-bold text-sm">{status.totalTickets.toLocaleString('en-IN')}</div>
          </div>
          <div className={`p-3 rounded-xl border ${status.walletReset.resetDue ? 'border-rose-500/40 bg-rose-500/10 text-rose-200' : 'border-slate-700 bg-slate-900/60 text-slate-200'} sm:col-span-1 col-span-2`}>
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider opacity-70 mb-1"><Wallet className="w-3 h-3" /> Wallet reset (Jan 1)</div>
            <div className="font-mono font-bold text-sm">
              Last: {status.walletReset.lastResetYear} · Now: {status.walletReset.currentIstYear}
            </div>
            <div className="text-[10px] opacity-80 font-mono">
              {status.walletReset.resetDue ? 'RESET DUE on next authenticated request' : 'No reset pending'}
              {!status.walletReset.resetEnabled && ' · flag off'}
            </div>
          </div>
        </div>
      )}

      {/* Guarded force wallet reset */}
      <div className="rounded-xl border border-rose-500/20 bg-rose-950/10 p-3">
        {!resetOpen ? (
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-rose-200/80">
              <span className="font-bold text-rose-300">Force wallet reset</span> — zeroes EVERY player&apos;s bankedChips immediately (Jan-1 style). Stats, passes and tickets are kept.
            </div>
            <button
              type="button"
              onClick={() => setResetOpen(true)}
              disabled={!status?.walletReset.resetEnabled}
              title={status?.walletReset.resetEnabled ? undefined : 'Disabled: set ADMIN_FORCE_WALLET_RESET=1 on the server to enable'}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-600 text-white text-[10px] font-bold uppercase tracking-wider transition flex items-center gap-1.5"
            >
              <AlertTriangle className="w-3 h-3" /> Reset
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-start gap-2 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-rose-300">This wipes EVERY player&apos;s bankedChips to 0. It cannot be undone from this panel.</p>
                <p className="text-rose-200/70 mt-0.5">Type <span className="font-mono font-bold text-white">RESET</span> to confirm.</p>
              </div>
              <button type="button" onClick={() => { setResetOpen(false); setResetConfirmText(''); }} className="ml-auto p-1 rounded-md text-slate-400 hover:text-white" aria-label="Cancel reset">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex gap-2">
              <input
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="RESET"
                className="flex-1 bg-slate-950 border border-rose-500/30 rounded-lg px-3 py-1.5 text-xs text-white font-mono focus:outline-none focus:border-rose-400"
              />
              <button
                type="button"
                onClick={() => void runWalletReset()}
                disabled={resetBusy || resetConfirmText !== 'RESET'}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:bg-slate-800 disabled:text-slate-600 text-white text-[10px] font-bold uppercase tracking-wider transition flex items-center gap-1.5"
              >
                {resetBusy && <Loader2 className="w-3 h-3 animate-spin" />} Execute
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Cyber Pass (Season Pass) dossier + support actions */}
      <div className="rounded-xl border border-gold/20 bg-bronze-dark/10 p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="text-xs font-bold text-gold-bright flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-gold" /> Cyber Pass support
          </h4>
          <span className="text-[10px] text-muted-foreground">(Season Pass dossier — separate from the ad-free Time Pass above)</span>
          <div className="ml-auto flex gap-1.5">
            <input
              value={dossierTag}
              onChange={(e) => setDossierTag(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void loadDossier(); }}
              placeholder="player tag e.g. VM-xxxxxx"
              className="bg-slate-950 border border-gold/30 rounded-lg px-2 py-1 text-xs text-slate-200 w-44 focus:outline-none focus:border-gold/50 font-mono"
            />
            <button
              type="button"
              onClick={() => void loadDossier()}
              disabled={dossierBusy || !dossierTag.trim()}
              className="px-3 py-1 rounded-lg bg-primary hover:bg-gold-bright disabled:bg-slate-800 disabled:text-slate-600 text-primary-foreground text-[10px] font-bold uppercase tracking-wider transition flex items-center gap-1"
            >
              {dossierBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />} Load
            </button>
          </div>
        </div>

        {dossier && (
          <div className="space-y-2">
            {/* Dossier readout */}
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
              <span className="text-emerald-300 font-bold">{dossier.player.userTag}</span>
              <span className="text-slate-500">{dossier.player.name}</span>
              <span className={`px-2 py-0.5 rounded-full font-bold uppercase border ${dossier.cyber.hasElitePass ? 'bg-amber-500/10 text-amber-300 border-amber-500/30' : 'bg-slate-800/60 text-slate-400 border-slate-700'}`}>
                {dossier.cyber.hasElitePass ? '👑 Elite' : 'Free pass'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-800/60 text-slate-300 border border-slate-700">Tier {dossier.cyber.tier}/20</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-800/60 text-slate-300 border border-slate-700">{dossier.cyber.passXp.toLocaleString('en-IN')} Pass XP</span>
              {(() => {
                // Mirror the player page: passXpToday only counts for its stored
                // UTC day — a stale day means 0 earned today (shown in the day badge).
                const effToday = dossier.cyber.passXpDate === new Date().toISOString().slice(0, 10) ? dossier.cyber.passXpToday : 0;
                return (
                  <span className={`px-2 py-0.5 rounded-full border ${dossier.cyber.isCappedToday ? 'bg-rose-500/10 text-rose-300 border-rose-500/30' : 'bg-slate-800/60 text-slate-400 border-slate-700'}`}>
                    Today {effToday.toLocaleString('en-IN')}/1,500 · day {dossier.cyber.passXpDate ?? '—'}
                  </span>
                );
              })()}
              <span className="px-2 py-0.5 rounded-full bg-slate-800/60 text-slate-400 border border-slate-700">
                claimed F:{dossier.cyber.claimedFree.length ? dossier.cyber.claimedFree.join(',') : '—'} / E:{dossier.cyber.claimedElite.length ? dossier.cyber.claimedElite.join(',') : '—'}
              </span>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2 text-[10px]">
              {!dossier.cyber.hasElitePass && (
                <button
                  type="button"
                  onClick={() => void cyberAction({ action: 'cyber_grant_elite', userTag: dossier.player.userTag })}
                  disabled={dossierBusy}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/90 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold uppercase tracking-wider transition flex items-center gap-1"
                >
                  <Crown className="w-3 h-3" /> Comp Elite Pass
                </button>
              )}
              <div className="flex items-center gap-1">
                <input
                  value={cyberXp}
                  onChange={(e) => setCyberXp(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="Set Pass XP"
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 w-28 focus:outline-none focus:border-gold/50 font-mono"
                />
                <button
                  type="button"
                  onClick={() => { if (cyberXp !== '') void cyberAction({ action: 'cyber_set_xp', userTag: dossier.player.userTag, xp: Number(cyberXp) }); }}
                  disabled={dossierBusy || cyberXp === ''}
                  className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white font-bold uppercase tracking-wider transition"
                >
                  Set XP
                </button>
              </div>
              <div className="flex items-center gap-1">
                <select value={unclaimTrack} onChange={(e) => setUnclaimTrack(e.target.value as 'free' | 'elite')} className="bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-1.5 text-xs text-slate-200">
                  <option value="free">free</option>
                  <option value="elite">elite</option>
                </select>
                <select value={unclaimTier} onChange={(e) => setUnclaimTier(e.target.value)} className="bg-slate-950 border border-slate-700 rounded-lg px-1.5 py-1.5 text-xs text-slate-200">
                  {Array.from({ length: 20 }, (_, i) => <option key={i + 1} value={String(i + 1)}>T{i + 1}</option>)}
                </select>
                <button
                  type="button"
                  onClick={() => void cyberAction({ action: 'cyber_unclaim', userTag: dossier.player.userTag, tier: Number(unclaimTier), track: unclaimTrack })}
                  disabled={dossierBusy}
                  className="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 disabled:opacity-50 text-white font-bold uppercase tracking-wider transition"
                  title="Re-open a claimed tier. Already-granted chips/cosmetics are NOT clawed back."
                >
                  Unclaim tier
                </button>
              </div>
            </div>

            {/* ── Daily Claims support (same dossier lookup) ── */}
            {dossier.claims && (
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-950/10 p-2.5 space-y-2">
                <div className="flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-emerald-300" />
                  <span className="text-xs font-bold text-emerald-200">Daily Claims support</span>
                  <span className="text-[10px] text-emerald-200/50">(streak / claim day / freeze fixes — chips are NOT touched)</span>
                </div>

                {/* Readout */}
                <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono">
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-emerald-300">Streak: {dossier.claims.dailyStreak}d</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">Last daily: {dossier.claims.lastDailyClaim ?? 'never'}</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-reward">Freezes: {dossier.claims.streakFreezes}/3</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-400">Hourly: {dossier.claims.lastHourlyClaim ? new Date(dossier.claims.lastHourlyClaim).toISOString().slice(0, 16).replace('T', ' ') + 'Z' : 'never'}</span>
                </div>

                {/* Recent activity */}
                {dossier.claims.recentDaily.length > 0 && (
                  <div className="text-[10px] font-mono">
                    <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-1.5">
                      <div className="text-slate-500 uppercase tracking-wider mb-1">Recent daily claims</div>
                      {dossier.claims.recentDaily.slice(0, 5).map((r) => (
                        <div key={r.id} className="text-slate-300 flex justify-between gap-2">
                          <span>{r.day}</span><span className="text-slate-500">streak {r.streak}</span><span className="text-emerald-400">+{r.reward.toLocaleString('en-IN')}c</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Snowflake className="w-3 h-3 text-reward shrink-0" />
                    <input value={claimsStreak} onChange={(e) => setClaimsStreak(e.target.value.replace(/[^0-9]/g, ''))} placeholder="streak 0-365" className="bg-slate-950 border border-emerald-500/30 rounded-lg px-2 py-1 text-xs text-slate-200 w-32 focus:outline-none focus:border-emerald-400 font-mono" />
                    <button type="button" onClick={() => void cyberAction({ action: 'claims_set_streak', userTag: dossier.player.userTag, streak: Number(claimsStreak) })} disabled={dossierBusy || claimsStreak === ''} className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-600 text-white text-[10px] font-bold uppercase tracking-wider transition">Set streak</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Flame className="w-3 h-3 text-amber-400 shrink-0" />
                    <input value={claimsDate} onChange={(e) => setClaimsDate(e.target.value)} placeholder="YYYY-MM-DD | today | clear" className="bg-slate-950 border border-emerald-500/30 rounded-lg px-2 py-1 text-xs text-slate-200 w-48 focus:outline-none focus:border-emerald-400 font-mono" />
                    <button type="button" onClick={() => void cyberAction({ action: 'claims_set_last_daily', userTag: dossier.player.userTag, date: claimsDate.trim() })} disabled={dossierBusy || !claimsDate.trim()} className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-600 text-white text-[10px] font-bold uppercase tracking-wider transition">Set claim day</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Snowflake className="w-3 h-3 text-reward shrink-0" />
                    <input value={claimsFreezes} onChange={(e) => setClaimsFreezes(e.target.value.replace(/[^0-9]/g, ''))} placeholder="freezes 0-3" className="bg-slate-950 border border-emerald-500/30 rounded-lg px-2 py-1 text-xs text-slate-200 w-32 focus:outline-none focus:border-emerald-400 font-mono" />
                    <button type="button" onClick={() => void cyberAction({ action: 'claims_set_freezes', userTag: dossier.player.userTag, count: Number(claimsFreezes) })} disabled={dossierBusy || claimsFreezes === ''} className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-600 text-white text-[10px] font-bold uppercase tracking-wider transition">Set freezes</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section toggle + filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border border-slate-800 bg-slate-900/60 p-0.5">
          {(['orders', 'ledger', 'cosmetics'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => { setSection(s); setOffset(0); }}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition ${section === s ? 'bg-emerald-500 text-white' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {s === 'orders' ? 'Pass Orders' : s === 'ledger' ? 'Ticket Ledger' : 'Cosmetics'}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            value={userFilter}
            onChange={(e) => { setUserFilter(e.target.value); setOffset(0); }}
            placeholder="player tag"
            className="bg-slate-950 border border-slate-800 rounded-lg pl-7 pr-2 py-1.5 text-xs text-slate-200 w-36 focus:outline-none focus:border-emerald-500/50"
          />
        </div>
        {section === 'orders' ? (
          <>
            <select value={storeFilter} onChange={(e) => { setStoreFilter(e.target.value); setOffset(0); }} className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200">
              {STORES.map((s) => <option key={s} value={s}>{s === '' ? 'All stores' : s}</option>)}
            </select>
            <select value={skuFilter} onChange={(e) => { setSkuFilter(e.target.value); setOffset(0); }} className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200">
              <option value="">All SKUs</option>
              {(status?.plans ?? []).map((p) => <option key={p.sku} value={p.sku}>{p.sku}</option>)}
            </select>
          </>
        ) : section === 'cosmetics' ? (
          <select value={cosTypeFilter} onChange={(e) => { setCosTypeFilter(e.target.value); setOffset(0); }} className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200">
            {COS_TYPES.map((t) => <option key={t} value={t}>{t === '' ? 'All types' : COS_TYPE_META[t]?.label ?? t}</option>)}
          </select>
        ) : (
          <select value={reasonFilter} onChange={(e) => { setReasonFilter(e.target.value); setOffset(0); }} className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-xs text-slate-200">
            {REASONS.map((r) => <option key={r} value={r}>{r === '' ? 'All reasons' : r}</option>)}
          </select>
        )}
      </div>

      {/* Cosmetics lifetime breakdown (global, filter-independent) */}
      {section === 'cosmetics' && byType.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] uppercase tracking-wider text-slate-500">Lifetime</span>
          {byType.map((g) => (
            <div key={g.itemType} className="px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900/60 text-[10px] text-slate-400">
              <span className="font-bold text-slate-200">{COS_TYPE_META[g.itemType]?.label ?? g.itemType}</span>
              {' · '}{g.count} row{g.count === 1 ? '' : 's'} ·{' '}
              <span className={`font-mono font-bold ${g.chips < 0 ? 'text-rose-300' : g.chips > 0 ? 'text-emerald-300' : 'text-slate-500'}`}>
                {g.chips === 0 ? '±0c' : `${g.chips > 0 ? '+' : ''}${g.chips.toLocaleString('en-IN')}c`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Tables */}
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 overflow-x-auto">
        {section === 'orders' ? (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-800">
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Player</th>
                <th className="px-3 py-2">Store</th>
                <th className="px-3 py-2">SKU</th>
                <th className="px-3 py-2 text-right">Price</th>
                <th className="px-3 py-2 text-right">Tickets</th>
                <th className="px-3 py-2">Pass until</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 && (
                <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">No pass orders match. Admin grants show store=<span className="font-mono">admin</span>; real purchases show play/appstore.</td></tr>
              )}
              {orders.map((o) => (
                <tr key={o.id} className="border-b border-slate-900 last:border-0">
                  <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{fmtWhen(o.createdAt)}</td>
                  <td className="px-3 py-2">
                    <span className="font-mono text-emerald-300">{o.userTag}</span>
                    <span className="text-slate-500 ml-1.5">{o.playerName}</span>
                  </td>
                  <td className="px-3 py-2">{storeBadge(o.store)}</td>
                  <td className="px-3 py-2 font-mono text-slate-300">{o.sku} <span className="text-slate-600">({o.durationDays}d)</span></td>
                  <td className="px-3 py-2 text-right font-mono text-slate-300">{o.store === 'admin' ? '—' : fmtUsdMicros(o.priceUsdMicros)}</td>
                  <td className="px-3 py-2 text-right font-mono text-reward">+{o.ticketsGranted}</td>
                  <td className="px-3 py-2 font-mono text-slate-400 whitespace-nowrap" title={o.adFreeUntilAfter}>{fmtDaysLeft(o.adFreeUntilAfter)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : section === 'cosmetics' ? (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-800">
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Player</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2 text-right">Chips</th>
              </tr>
            </thead>
            <tbody>
              {purchases.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">No cosmetic ledger rows match. Shop skin buys, Elite Pass unlocks and season-pass claims land here.</td></tr>
              )}
              {purchases.map((p) => {
                const meta = COS_TYPE_META[p.itemType];
                return (
                  <tr key={p.id} className="border-b border-slate-900 last:border-0">
                    <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{fmtWhen(p.createdAt)}</td>
                    <td className="px-3 py-2">
                      <span className="font-mono text-emerald-300">{p.userTag}</span>
                      <span className="text-slate-500 ml-1.5">{p.playerName}</span>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${meta?.tone ?? 'bg-slate-500/10 text-slate-300 border-slate-500/30'}`}>{meta?.label ?? p.itemType}</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-300 max-w-[180px] truncate" title={p.itemId}>{getCosmeticById(p.itemId)?.name ?? p.itemId}</td>
                    <td className={`px-3 py-2 text-right font-mono font-bold ${p.amountChips < 0 ? 'text-rose-300' : p.amountChips > 0 ? 'text-emerald-300' : 'text-slate-600'}`}>
                      {p.amountChips === 0 ? '—' : `${p.amountChips > 0 ? '+' : ''}${p.amountChips.toLocaleString('en-IN')}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-800">
                <th className="px-3 py-2">When</th>
                <th className="px-3 py-2">Player</th>
                <th className="px-3 py-2 text-right">Delta</th>
                <th className="px-3 py-2">Reason</th>
                <th className="px-3 py-2">Ref</th>
              </tr>
            </thead>
            <tbody>
              {ledger.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-500">No ticket movements match. Every grant/spend lands here.</td></tr>
              )}
              {ledger.map((r) => (
                <tr key={r.id} className="border-b border-slate-900 last:border-0">
                  <td className="px-3 py-2 text-slate-400 whitespace-nowrap">{fmtWhen(r.createdAt)}</td>
                  <td className="px-3 py-2">
                    <span className="font-mono text-emerald-300">{r.userTag}</span>
                    <span className="text-slate-500 ml-1.5">{r.playerName}</span>
                  </td>
                  <td className={`px-3 py-2 text-right font-mono font-bold ${r.delta > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{r.delta > 0 ? `+${r.delta}` : r.delta}</td>
                  <td className="px-3 py-2"><span className="font-mono text-[10px] text-slate-300 bg-slate-800/60 border border-slate-700/60 px-1.5 py-0.5 rounded">{r.reason}</span></td>
                  <td className="px-3 py-2 font-mono text-[10px] text-slate-600 max-w-[140px] truncate">{r.refId ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination — Gmail-style: prev/next + page input + page size selector */}
      <Pagination
        page={Math.floor(offset / pageSize) + 1}
        pageSize={pageSize}
        total={total}
        onPageChange={(p) => setOffset((p - 1) * pageSize)}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setOffset(0);
        }}
      />
    </div>
  );
}
