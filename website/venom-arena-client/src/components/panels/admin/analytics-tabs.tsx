'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  DollarSign, Users, Coins, Award, Megaphone, Shield, Trophy,
  Castle, Server, AlertTriangle, Eye, TrendingUp, TrendingDown,
  Activity, Globe, Smartphone, Monitor, RefreshCw,
} from 'lucide-react';

// ═══════════════════════════════════════════════════════════════════════════
// SHARED HOOK — fetches all dashboard data once, shared across all tabs
// ═══════════════════════════════════════════════════════════════════════════

interface DashData {
  timestamp: string;
  revenue: any;
  analytics: any;
  economy: any;
  pass: any;
  ads: any;
  cheat: any;
  championship: any;
  clans: any;
  arenas: any;
  errors: any;
  moderation: any;
}

interface DashStateProps {
  data: DashData | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

// ── Shared dashboard fetch (ADMIN-DASH-SHARED-FETCH) ────────────────────────
// Every analytics tab (Revenue, Player Stats, Economy Health, Pass, Ads, Cheat
// Log, Championship, Clan Stats, Arenas, Errors, Moderation) mounts its own
// useDashboard. Previously each mount fetched independently AND re-fetched
// every 15s, so switching tabs quickly stacked 12-19s requests on the server
// (54 requests observed in one production session, 2026-11-22) and every tab
// sat on "Loading..." for minutes. The module-level cache + in-flight dedup
// below means all tabs share one request per TTL window regardless of how
// many tabs mount/unmount. The server also caches (ADMIN-DASH-CACHE, 30s) —
// this is the client-side mirror of that contract.
const DASH_CLIENT_TTL_MS = 30_000;
let dashClientCache: { at: number; payload: DashData } | null = null;
let dashClientInFlight: Promise<DashData | null> | null = null;

async function sharedDashboardFetch(): Promise<DashData | null> {
  if (dashClientCache && Date.now() - dashClientCache.at < DASH_CLIENT_TTL_MS) {
    return dashClientCache.payload;
  }
  if (!dashClientInFlight) {
    dashClientInFlight = (async () => {
      try {
        const res = await fetch('/api/admin/dashboard');
        if (res.ok) {
          const payload = (await res.json()) as DashData;
          dashClientCache = { at: Date.now(), payload };
          return payload;
        }
        return null;
      } catch {
        return null;
      } finally {
        dashClientInFlight = null;
      }
    })();
  }
  return dashClientInFlight;
}

function useDashboard() {
  const [data, setData] = useState<DashData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState(0);

  const fetcher = useCallback(async () => {
    try {
      const payload = await sharedDashboardFetch();
      if (payload) { setData(payload); setError(null); setLastRefresh(Date.now()); }
      else setError('Dashboard API error. Your admin session may have expired — try re-logging in. Will auto-retry.');
    } catch {
      setError('Network error reaching the dashboard API. Will auto-retry.');
    }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    fetcher();
    const interval = setInterval(fetcher, DASH_CLIENT_TTL_MS);
    return () => clearInterval(interval);
  }, [fetcher]);

  return { data, loading, error, lastRefresh, refresh: fetcher };
}

// Shared loading / error fallback — a failed dashboard fetch must NEVER render
// as an eternal fake "Loading...": show a real error card with a Retry button.
function DashFallback({ data, error, refresh }: DashStateProps) {
  if (error && !data) {
    return (
      <Card className="text-center py-8">
        <AlertTriangle className="w-6 h-6 text-rose-400 mx-auto mb-2" />
        <div className="text-sm font-bold text-slate-200 mb-1">Couldn&apos;t load dashboard data</div>
        <div className="text-[11px] text-slate-500 mb-3 max-w-md mx-auto">{error}</div>
        <button
          onClick={refresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-300 hover:bg-emerald-500/20 transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Retry now
        </button>
      </Card>
    );
  }
  return (
    <div className="flex items-center gap-2 text-slate-500 text-sm p-4">
      <RefreshCw className="w-4 h-4 animate-spin" /> Loading...
    </div>
  );
}

// ── Shared UI helpers ──────────────────────────────────────────────────────
/* eslint-disable-next-line no-undef -- React.ReactNode type comes from @types/react */
function Card({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`bg-slate-950 border border-slate-800 rounded-xl p-3 lg:p-2 ${className}`}>{children}</div>;
}
function Metric({ icon: Icon, label, value, sub }: { icon: any; label: string; value: string | number; sub?: string }) {
  return (
    <Card className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5 text-slate-500">
        <Icon className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
        <span className="text-[11px] lg:text-[10px] font-bold uppercase tracking-wide">{label}</span>
      </div>
      <div className="text-lg lg:text-sm font-black text-white">{value}</div>
      {sub && <div className="text-[10px] lg:text-[9px] text-slate-500">{sub}</div>}
    </Card>
  );
}
function SectionTitle({ icon: Icon, title, count }: { icon: any; title: string; count?: string }) {
  return (
    <div className="flex items-center gap-2 mb-2 lg:mb-1">
      <Icon className="w-3.5 h-3.5 lg:w-3 lg:h-3 text-emerald-400" />
      <span className="text-[11px] lg:text-[10px] font-bold uppercase text-slate-400">{title}</span>
      {count && <span className="text-[10px] lg:text-[9px] text-slate-600">({count})</span>}
    </div>
  );
}
function fmtMoney(v: number): string { return `$${v.toFixed(2)}`; }
function fmtNum(v: number): string { return v.toLocaleString(); }

// ═══════════════════════════════════════════════════════════════════════════
// 1. REVENUE DASHBOARD
// ═══════════════════════════════════════════════════════════════════════════
export function RevenueTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const r = data.revenue;
  const bp = r.ads.byPlatform ?? {};
  const mobileAdRev = ((bp.android?.revenue?.allTime ?? 0) + (bp.ios?.revenue?.allTime ?? 0));
  const desktopAdRev = (bp.web?.revenue?.allTime ?? 0);
  const unknownAdRev = (bp.unknown?.revenue?.allTime ?? 0);
  const mobileAdViews = ((bp.android?.views ?? 0) + (bp.ios?.views ?? 0));
  const desktopAdViews = (bp.web?.views ?? 0);
  const unknownAdViews = (bp.unknown?.views ?? 0);
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={DollarSign} title="Revenue Dashboard" />
      <div className="grid grid-cols-4 gap-2 lg:gap-1">
        <Metric icon={DollarSign} label="Today" value={fmtMoney(r.iap.today + r.passes.today + r.ads.today)} sub="IAP + Ads" />
        <Metric icon={TrendingUp} label="This Week" value={fmtMoney(r.iap.week + r.passes.week + r.ads.week)} sub="IAP + Ads" />
        <Metric icon={TrendingUp} label="This Month" value={fmtMoney(r.totals.monthlyRevenue)} sub="IAP + Ads" />
        <Metric icon={DollarSign} label="All-Time" value={fmtMoney(r.totals.revenue)} sub="IAP + Ads" />
      </div>
      <div className="grid grid-cols-3 gap-2 lg:gap-1">
        <Card>
          <div className="text-[10px] uppercase text-slate-500 mb-1">IAP Revenue</div>
          <div className="text-base font-bold text-emerald-400">{fmtMoney(r.iap.allTime + r.passes.allTime)}</div>
          <div className="text-[10px] text-slate-500">Chips {fmtMoney(r.iap.allTime)} · Pass {fmtMoney(r.passes.allTime)}</div>
          <div className="mt-1 text-[10px] text-slate-600">Month: {fmtMoney(r.iap.month + r.passes.month)}</div>
        </Card>
        <Card>
          <div className="text-[10px] uppercase text-slate-500 mb-1">Ad Revenue (est.)</div>
          <div className="text-base font-bold text-info">{fmtMoney(r.ads.allTime)}</div>
          <div className="text-[10px] text-slate-500">@ ~{fmtMoney(r.ads.cpm)} blended CPM</div>
          <div className="mt-1 text-[10px] text-slate-600">Month: {fmtMoney(r.ads.month)}</div>
        </Card>
        <Card>
          <div className="text-[10px] uppercase text-slate-500 mb-1">Infrastructure Cost</div>
          <div className="text-base font-bold text-rose-400">{fmtMoney(r.infra.monthlyCost)}/mo</div>
          <div className="text-[10px] text-slate-500">VPS + services</div>
          <div className="mt-1 text-[10px] text-slate-600">
            Profit: <span className={r.totals.profit >= 0 ? 'text-emerald-400' : 'text-rose-400'}>{fmtMoney(r.totals.profit)}/mo</span>
          </div>
        </Card>
      </div>
      <Card>
        <SectionTitle icon={Smartphone} title="Ad Revenue by Platform (All-Time)" />
        <div className="space-y-1 text-[11px] lg:text-[10px]">
          <div className="flex justify-between"><span className="text-slate-300">📱 Android (AdMob)</span><span className="font-mono text-slate-400">{fmtNum(bp.android?.views ?? 0)} views · {fmtMoney(bp.android?.revenue?.allTime ?? 0)}</span></div>
          <div className="flex justify-between"><span className="text-slate-300">📱 iOS (AdMob)</span><span className="font-mono text-slate-400">{fmtNum(bp.ios?.views ?? 0)} views · {fmtMoney(bp.ios?.revenue?.allTime ?? 0)}</span></div>
          <div className="flex justify-between"><span className="text-slate-300">🖥️ Desktop (Web AdSense)</span><span className="font-mono text-slate-400">{fmtNum(bp.web?.views ?? 0)} views · {fmtMoney(bp.web?.revenue?.allTime ?? 0)}</span></div>
          {unknownAdViews > 0 && (
            <div className="flex justify-between"><span className="text-slate-500">❓ Unknown (pre-tracking)</span><span className="font-mono text-slate-500">{fmtNum(unknownAdViews)} views · {fmtMoney(unknownAdRev)}</span></div>
          )}
          <div className="flex justify-between border-t border-slate-800 pt-1 font-bold"><span className="text-emerald-400">📱 Mobile total (Android + iOS)</span><span className="font-mono text-emerald-400">{fmtNum(mobileAdViews)} views · {fmtMoney(mobileAdRev)}</span></div>
          <div className="flex justify-between font-bold"><span className="text-info">🖥️ Desktop total (Web)</span><span className="font-mono text-info">{fmtNum(desktopAdViews)} views · {fmtMoney(desktopAdRev)}</span></div>
        </div>
      </Card>
      <div className="grid grid-cols-2 gap-2 lg:gap-1">
        <Metric icon={Users} label="ARPU" value={fmtMoney(r.totals.arpu)} sub="revenue per player (all-time)" />
        <Metric icon={Users} label="ARPDAU" value={fmtMoney(r.totals.arpDAU)} sub="revenue per DAU (today)" />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. PLAYER ANALYTICS
// ═══════════════════════════════════════════════════════════════════════════
export function AnalyticsTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const a = data.analytics;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Users} title="Player Analytics" />
      <div className="grid grid-cols-4 gap-2 lg:gap-1">
        <Metric icon={Activity} label="DAU" value={fmtNum(a.dau)} sub="unique players today" />
        <Metric icon={Users} label="MAU" value={fmtNum(a.mau)} sub="last 30 days" />
        <Metric icon={TrendingUp} label="New Today" value={fmtNum(a.newPlayersToday)} sub="registrations" />
        <Metric icon={TrendingDown} label="Churned" value={fmtNum(a.churnedPlayers)} sub="inactive 7+ days" />
      </div>
      <div className="grid grid-cols-2 gap-2 lg:gap-1">
        <Metric icon={Activity} label="Stickiness" value={`${a.retention.dauMauRatio.toFixed(1)}%`} sub="DAU/MAU ratio" />
        <Metric icon={TrendingUp} label="New This Week" value={fmtNum(a.newPlayersWeek)} sub="last 7 days" />
      </div>
      {a.geoDistribution.length > 0 && (
        <Card>
          <SectionTitle icon={Globe} title="Geographic Distribution (Top 10)" />
          <div className="space-y-1">
            {a.geoDistribution.map((g: any, i: number) => (
              <div key={i} className="flex items-center justify-between text-[11px] lg:text-[10px]">
                <span className="font-mono text-slate-300">{g.country}</span>
                <span className="font-bold text-slate-400">{fmtNum(g.count)} players</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. ECONOMY HEALTH
// ═══════════════════════════════════════════════════════════════════════════
export function EconomyHealthTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const e = data.economy;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Coins} title="Economy Health" />
      <div className="grid grid-cols-3 gap-2 lg:gap-1">
        <Metric icon={Coins} label="Chips in Circulation" value={fmtNum(e.totalChipsInCirculation)} sub="total banked" />
        <Metric icon={TrendingUp} label="Faucet (24h)" value={fmtNum(e.faucetToday.total)} sub="chips created" />
        <Metric icon={TrendingDown} label="Sink (24h)" value={fmtNum(e.sinkToday.total)} sub="chips destroyed" />
      </div>
      <Card>
        <SectionTitle icon={Activity} title="Chip Flow Breakdown (Today)" />
        <div className="space-y-1 text-[11px] lg:text-[10px]">
          <div className="flex justify-between"><span className="text-emerald-400">↑ Hourly claims</span><span className="font-mono">{fmtNum(e.faucetToday.hourly)}</span></div>
          <div className="flex justify-between"><span className="text-emerald-400">↑ Ad rewards</span><span className="font-mono">{fmtNum(e.faucetToday.ads)}</span></div>
          <div className="flex justify-between"><span className="text-emerald-400">↑ Extractions</span><span className="font-mono">{fmtNum(e.faucetToday.extractions)}</span></div>
          <div className="flex justify-between border-t border-slate-800 pt-1"><span className="text-rose-400">↓ Deaths (Arena Entry loss)</span><span className="font-mono">{fmtNum(e.sinkToday.deaths)}</span></div>
          <div className="flex justify-between border-t border-slate-800 pt-1 font-bold">
            <span className={e.inflationRate >= 0 ? 'text-amber-400' : 'text-emerald-400'}>
              {e.inflationRate >= 0 ? '⚠ Net inflation' : '✓ Net deflation'}
            </span>
            <span className="font-mono">{e.inflationRate >= 0 ? '+' : ''}{fmtNum(e.inflationRate)}</span>
          </div>
        </div>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. SEASON PASS ANALYTICS
// ═══════════════════════════════════════════════════════════════════════════
export function PassTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const p = data.pass;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Award} title="Season Pass Analytics" />
      <div className="grid grid-cols-2 gap-2 lg:gap-1">
        <Metric icon={Award} label="Elite Pass Holders" value={fmtNum(p.eliteHolders)} sub="purchased elite" />
        <Metric icon={Users} label="Total Players" value={fmtNum(data.analytics.totalPlayers)} sub="potential pass users" />
      </div>
      {p.tiers.length > 0 && (
        <Card>
          <SectionTitle icon={Award} title="Tier Claim Distribution" count={`${p.tiers.length} tiers`} />
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {p.tiers.map((t: any, i: number) => (
              <div key={i} className="flex items-center gap-2 text-[11px] lg:text-[10px]">
                <span className="font-mono text-slate-400 w-20">{t.name || t.tier}</span>
                <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${Math.min(100, (t.claimed / (data.analytics.totalPlayers || 1)) * 100)}%` }} />
                </div>
                <span className="font-mono text-slate-300 w-12 text-right">{fmtNum(t.claimed)}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. AD PERFORMANCE
// ═══════════════════════════════════════════════════════════════════════════
export function AdPerformanceTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const a = data.ads;
  const bp = a.byPlatform ?? {};
  const total = Math.max(1, a.views.allTime);
  const platformRows = [
    { key: 'android', label: '📱 Android (AdMob)', color: 'bg-emerald-500' },
    { key: 'ios', label: '📱 iOS (AdMob)', color: 'bg-bronze' },
    { key: 'web', label: '🖥️ Desktop Web (AdSense)', color: 'bg-info' },
    { key: 'unknown', label: '❓ Unknown', color: 'bg-slate-600' },
  ].filter((p) => (bp[p.key]?.views ?? 0) > 0);
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Megaphone} title="Ad Performance" />
      <div className="grid grid-cols-4 gap-2 lg:gap-1">
        <Metric icon={Megaphone} label="Views Today" value={fmtNum(a.views.today)} />
        <Metric icon={TrendingUp} label="Views Week" value={fmtNum(a.views.week)} />
        <Metric icon={TrendingUp} label="Views Month" value={fmtNum(a.views.month)} />
        <Metric icon={Megaphone} label="All-Time" value={fmtNum(a.views.allTime)} />
      </div>
      <div className="grid grid-cols-2 gap-2 lg:gap-1">
        <Metric icon={Activity} label="Completion Rate" value={`${a.completionRate.toFixed(1)}%`} sub="ads that earned reward" />
        <Metric icon={DollarSign} label="Est. Revenue" value={fmtMoney(a.estimatedRevenue)} sub={`@ ~${fmtMoney(data.revenue.ads.cpm)} blended CPM`} />
      </div>
      {platformRows.length > 0 && (
        <Card>
          <SectionTitle icon={Smartphone} title="Views by Platform (All-Time)" count={`${platformRows.length} surfaces`} />
          <div className="space-y-1.5">
            {platformRows.map((p) => {
              const stat = bp[p.key] ?? {};
              const views = stat.views ?? 0;
              return (
                <div key={p.key} className="text-[11px] lg:text-[10px]">
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="text-slate-300">{p.label}</span>
                    <span className="font-mono text-slate-400">
                      {fmtNum(views)} · {Number(stat.completionRate ?? 0).toFixed(0)}% done · {fmtMoney(stat.revenue?.allTime ?? 0)}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                    <div className={`h-full ${p.color} rounded-full`} style={{ width: `${(views / total) * 100}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 pt-1.5 border-t border-slate-800 text-[10px] text-slate-500 flex justify-between">
            <span>Per-platform CPMs are env-tunable (AD_CPM_ANDROID / AD_CPM_IOS / AD_CPM_WEB)</span>
            <span className="flex items-center gap-2"><Monitor className="inline h-3 w-3" /> web = desktop revenue</span>
          </div>
        </Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. CHEAT DETECTION LOG
// ═══════════════════════════════════════════════════════════════════════════
export function CheatTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const c = data.cheat;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Shield} title="Cheat Detection & Bans" />
      <div className="grid grid-cols-2 gap-2 lg:gap-1">
        <Metric icon={Shield} label="Banned Players" value={fmtNum(c.bannedCount)} sub="currently banned" />
        <Metric icon={AlertTriangle} label="Anti-Cheat" value="Active" sub="speed/teleport/score detection" />
      </div>
      {c.bannedList.length > 0 && (
        <Card>
          <SectionTitle icon={Shield} title="Banned Players (Top 20)" count={`${c.bannedList.length} shown`} />
          <div className="space-y-1 max-h-48 overflow-y-auto">
            {c.bannedList.map((p: any, i: number) => (
              <div key={i} className="flex justify-between text-[11px] lg:text-[10px]">
                <span className="font-mono text-rose-400">{p.userTag}</span>
                <span className="text-slate-500">{p.name} {p.email ? `· ${p.email}` : ''}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 7. CHAMPIONSHIP TRACKING
// ═══════════════════════════════════════════════════════════════════════════
export function ChampionshipTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const c = data.championship;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Trophy} title="Championship Tracking" />
      <div className="grid grid-cols-3 gap-2 lg:gap-1">
        <Metric icon={Users} label="Registrations" value={fmtNum(c.registrations)} />
        <Metric icon={Trophy} label="Days Remaining" value={c.daysRemaining} sub="until year end" />
        <Metric icon={Activity} label="Status" value={c.daysRemaining > 0 ? 'Active' : 'Ended'} />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 8. CLAN ANALYTICS
// ═══════════════════════════════════════════════════════════════════════════
export function ClanTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const c = data.clans;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Castle} title="Clan Analytics" />
      <div className="grid grid-cols-4 gap-2 lg:gap-1">
        <Metric icon={Castle} label="Total Clans" value={fmtNum(c.total)} />
        <Metric icon={Trophy} label="Active Wars" value={fmtNum(c.activeWars)} />
        <Metric icon={CheckCircle2} label="Completed Wars" value={fmtNum(c.completedWars)} />
        <Metric icon={Coins} label="Total Escrow" value={fmtNum(c.totalEscrow)} sub="chips deposited" />
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 9. ARENA UTILIZATION
// ═══════════════════════════════════════════════════════════════════════════
export function ArenaTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const a = data.arenas;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Server} title="Arena Utilization (7-day)" count={`${a.totalTiers} tiers total`} />
      {a.popular.length > 0 ? (
        <Card>
          <div className="space-y-1 max-h-64 overflow-y-auto">
            {a.popular.map((arena: any, i: number) => (
              <div key={i} className="flex items-center justify-between text-[11px] lg:text-[10px] bg-slate-900/50 rounded-lg px-2 py-1.5 lg:px-1.5 lg:py-1">
                <span className="font-mono text-slate-300">{arena.arenaId}</span>
                <div className="flex items-center gap-3">
                  <span className="text-slate-500">{fmtNum(arena.matches)} matches</span>
                  <span className="text-slate-500">{arena.avgDuration}s avg</span>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : (
        <Card><div className="text-[11px] text-slate-500">No match data in the last 7 days.</div></Card>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 10. ERROR RATE MONITOR
// ═══════════════════════════════════════════════════════════════════════════
export function ErrorTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const e = data.errors;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={AlertTriangle} title="Error Rate & System Health" />
      <div className="grid grid-cols-2 gap-2 lg:gap-1">
        <Metric icon={e.webServerOnline ? CheckCircle2 : XCircle} label="Web Server" value={e.webServerOnline ? 'Online' : 'Offline'} />
        <Metric icon={e.gameServerOnline ? CheckCircle2 : XCircle} label="Game Server" value={e.gameServerOnline ? 'Online' : 'Offline'} />
      </div>
      <Card>
        <div className="text-[11px] lg:text-[10px] text-slate-400 space-y-1">
          <div>• Monitor tab shows live infrastructure metrics (CPU, memory, arenas, players)</div>
          <div>• Sentry integration is ready — set SENTRY_DSN to enable error tracking</div>
          <div>• Game server /health endpoint at :3001/health provides live status</div>
          <div>• Web server /api/health checks all 18 DB tables on each call</div>
        </div>
      </Card>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 11. CONTENT MODERATION QUEUE
// ═══════════════════════════════════════════════════════════════════════════
export function ModerationTab() {
  const { data, loading, error, refresh } = useDashboard();
  if (!data) return <DashFallback data={data} loading={loading} error={error} refresh={refresh} />;
  const m = data.moderation;
  return (
    <div className="space-y-3 lg:space-y-1.5">
      <SectionTitle icon={Eye} title="Content Moderation Queue" />
      <div className="grid grid-cols-3 gap-2 lg:gap-1">
        <Metric icon={Eye} label="Pending Clips" value={fmtNum(m.pendingClips)} sub="awaiting review" />
        <Metric icon={CheckCircle2} label="Featured Clips" value={fmtNum(m.featuredClips)} sub="currently featured" />
        <Metric icon={Shield} label="Banned Players" value={fmtNum(m.bannedPlayers)} sub="see Cheat tab for list" />
      </div>
      {m.pendingClips > 0 && (
        <Card>
          <div className="text-[11px] lg:text-[10px] text-amber-400">
            ⚠ {m.pendingClips} clip(s) pending review. Go to the Clips tab to approve or reject.
          </div>
        </Card>
      )}
    </div>
  );
}

// ── icons needed by components ────────────────────────────────────────────
import { CheckCircle2, XCircle } from 'lucide-react';
