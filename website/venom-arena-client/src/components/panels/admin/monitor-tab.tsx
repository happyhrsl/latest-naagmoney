'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Activity, Server, Globe, Users, Zap,
  CheckCircle2, XCircle, AlertCircle, RefreshCw, Cpu, HardDrive,
} from 'lucide-react';

interface MonitorData {
  timestamp: number;
  web: { status: string; uptime: number; memoryMB: number; responseTimeMs: number };
  gameServer: {
    status: string; arenas?: number; players?: number;
    stats?: Record<string, { players: number; maxPlayers: number }>;
  };
  database: {
    status: string; players?: number; pendingResults?: number;
    matchesToday?: number; extractionsToday?: number; deathsToday?: number;
    newPlayersToday?: number;
  };
  regions: Array<{ region: string; host: string; port: number; status: string }>;
  activeArenas: Array<{ arenaId: string; players: number; maxPlayers: number }>;
  totalArenas: number;
}

function StatusBadge({ status }: { status: string }) {
  if (status === 'online')
    return <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400"><CheckCircle2 className="w-3 h-3" />Online</span>;
  if (status === 'degraded')
    return <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-400"><AlertCircle className="w-3 h-3" />Degraded</span>;
  return <span className="inline-flex items-center gap-1 text-xs font-bold text-rose-400"><XCircle className="w-3 h-3" />Offline</span>;
}

function MetricCard({ icon: Icon, label, value, sub }: { icon: any; label: string; value: string | number; sub?: string }) {
  return (
    <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 lg:p-2 flex flex-col gap-1">
      <div className="flex items-center gap-1.5 text-slate-500">
        <Icon className="w-3.5 h-3.5 lg:w-3 lg:h-3" />
        <span className="text-[11px] lg:text-[10px] font-bold uppercase tracking-wide">{label}</span>
      </div>
      <div className="text-lg lg:text-sm font-black text-white">{value}</div>
      {sub && <div className="text-[10px] lg:text-[9px] text-slate-500">{sub}</div>}
    </div>
  );
}

function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function MonitorTab() {
  const [data, setData] = useState<MonitorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastRefresh, setLastRefresh] = useState(0);

  const fetchMonitor = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/monitor');
      if (res.ok) {
        const json = await res.json();
        setData(json);
        setLastRefresh(Date.now());
      }
    } catch {
      // silent — next poll will retry
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMonitor();
    const interval = setInterval(fetchMonitor, 5000); // refresh every 5s
    return () => clearInterval(interval);
  }, [fetchMonitor]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center py-12">
        <RefreshCw className="w-6 h-6 text-slate-600 animate-spin" />
        <span className="ml-2 text-sm text-slate-500">Loading live metrics...</span>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="text-center py-12 text-slate-500 text-sm">
        Failed to load monitoring data. <button onClick={fetchMonitor} className="text-emerald-400 underline">Retry</button>
      </div>
    );
  }

  const onlineRegions = data.regions.filter(r => r.status === 'online').length;
  const offlineRegions = data.regions.filter(r => r.status === 'offline').length;

  return (
    <div className="space-y-3 lg:space-y-1.5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 lg:w-3 lg:h-3 text-emerald-400" />
          <h3 className="text-sm lg:text-[11px] font-bold text-slate-200">Live Infrastructure Monitor</h3>
        </div>
        <div className="flex items-center gap-2 text-[10px] lg:text-[9px] text-slate-500">
          <span>Auto-refresh: 5s</span>
          <span>•</span>
          <span>Last: {lastRefresh ? new Date(lastRefresh).toLocaleTimeString() : '—'}</span>
        </div>
      </div>

      {/* Infrastructure Status Cards */}
      <div className="grid grid-cols-3 gap-2 lg:gap-1">
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 lg:p-1.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] lg:text-[10px] font-bold uppercase text-slate-500">Web Server</span>
            <StatusBadge status={data.web.status} />
          </div>
          <div className="text-[11px] lg:text-[10px] text-slate-400 space-y-0.5">
            <div className="flex justify-between"><span>Uptime</span><span className="font-mono text-slate-300">{formatUptime(data.web.uptime)}</span></div>
            <div className="flex justify-between"><span>Memory</span><span className="font-mono text-slate-300">{data.web.memoryMB} MB</span></div>
            <div className="flex justify-between"><span>API Latency</span><span className="font-mono text-slate-300">{data.web.responseTimeMs}ms</span></div>
          </div>
        </div>

        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 lg:p-1.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] lg:text-[10px] font-bold uppercase text-slate-500">Game Server</span>
            <StatusBadge status={data.gameServer.status} />
          </div>
          <div className="text-[11px] lg:text-[10px] text-slate-400 space-y-0.5">
            <div className="flex justify-between"><span>Arenas</span><span className="font-mono text-slate-300">{data.gameServer.arenas ?? 0}</span></div>
            <div className="flex justify-between"><span>Players</span><span className="font-mono text-emerald-400 font-bold">{data.gameServer.players ?? 0}</span></div>
            <div className="flex justify-between"><span>Tick Rate</span><span className="font-mono text-slate-300">60 Hz</span></div>
          </div>
        </div>

        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 lg:p-1.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] lg:text-[10px] font-bold uppercase text-slate-500">Database</span>
            <StatusBadge status={data.database.status} />
          </div>
          <div className="text-[11px] lg:text-[10px] text-slate-400 space-y-0.5">
            <div className="flex justify-between"><span>Total Players</span><span className="font-mono text-slate-300">{data.database.players ?? 0}</span></div>
            <div className="flex justify-between"><span>Pending Results</span><span className="font-mono text-slate-300">{data.database.pendingResults ?? 0}</span></div>
            <div className="flex justify-between"><span>Matches Today</span><span className="font-mono text-slate-300">{data.database.matchesToday ?? 0}</span></div>
          </div>
        </div>
      </div>

      {/* Player Activity Metrics */}
      <div className="grid grid-cols-4 gap-2 lg:gap-1">
        <MetricCard icon={Users} label="New Players" value={data.database.newPlayersToday ?? 0} sub="last 24h" />
        <MetricCard icon={Zap} label="Extractions" value={data.database.extractionsToday ?? 0} sub="last 24h" />
        <MetricCard icon={XCircle} label="Deaths" value={data.database.deathsToday ?? 0} sub="last 24h" />
        <MetricCard icon={Activity} label="Active Arenas" value={`${data.activeArenas.length}/${data.totalArenas}`} sub="with players" />
      </div>

      {/* Regional Server Status */}
      <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 lg:p-1.5">
        <div className="flex items-center gap-2 mb-2 lg:mb-1">
          <Globe className="w-3.5 h-3.5 lg:w-3 lg:h-3 text-info" />
          <span className="text-[11px] lg:text-[10px] font-bold uppercase text-slate-400">
            Regional Servers ({onlineRegions} online, {offlineRegions} offline)
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2 lg:gap-1">
          {data.regions.map(r => (
            <div key={r.region} className="flex items-center justify-between bg-slate-900/50 rounded-lg px-2 py-1.5 lg:px-1.5 lg:py-1">
              <span className="text-[11px] lg:text-[10px] font-mono font-bold text-slate-300">{r.region}</span>
              <StatusBadge status={r.status} />
            </div>
          ))}
        </div>
      </div>

      {/* Active Arenas (only show if there are any) */}
      {data.activeArenas.length > 0 && (
        <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 lg:p-1.5">
          <div className="flex items-center gap-2 mb-2 lg:mb-1">
            <Server className="w-3.5 h-3.5 lg:w-3 lg:h-3 text-emerald-400" />
            <span className="text-[11px] lg:text-[10px] font-bold uppercase text-slate-400">Active Arena Instances</span>
          </div>
          <div className="space-y-1 max-h-48 overflow-y-auto">
            {data.activeArenas.map(arena => (
              <div key={arena.arenaId} className="flex items-center justify-between bg-slate-900/50 rounded-lg px-2.5 py-1.5 lg:px-1.5 lg:py-1">
                <span className="text-[11px] lg:text-[10px] font-mono text-slate-300">{arena.arenaId}</span>
                <div className="flex items-center gap-2">
                  <div className="w-16 lg:w-10 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full"
                      style={{ width: `${(arena.players / arena.maxPlayers) * 100}%` }}
                    />
                  </div>
                  <span className="text-[10px] lg:text-[9px] font-mono text-slate-400">{arena.players}/{arena.maxPlayers}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Resource usage */}
      <div className="grid grid-cols-2 gap-2 lg:gap-1">
        <MetricCard icon={Cpu} label="Web Memory" value={`${data.web.memoryMB} MB`} sub="RSS" />
        <MetricCard icon={HardDrive} label="API Response" value={`${data.web.responseTimeMs} ms`} sub="monitor endpoint" />
      </div>
    </div>
  );
}
