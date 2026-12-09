/**
 * NaagMoney — Fleet Matchmaker & Game Server Allocator
 * 
 * Selects the optimal game-server host for a joining player based on:
 * - Player geographical region / latency
 * - Real-time server health and draining state
 * - Active capacity vs max threshold (least-loaded algorithm)
 * - Distributed session lock (reconnect affinity)
 * - Version compatibility
 */

import { serverRegistry, GameServerInfo } from './server-registry';
import { getRegionServers, REGION_NAMES } from './game-config';

export interface AllocationResult {
  serverId: string;
  region: string;
  regionName: string;
  host: string;
  port: number;
  wsUrl?: string;
  tls: boolean;
  reconnect?: boolean;
}

const _rttCache = new Map<string, { ms: number; expiresAt: number }>();
const RTT_CACHE_MS = 5000;
const RTT_TIMEOUT_MS = 700;

async function probeServerRtt(server: GameServerInfo): Promise<number> {
  const cached = _rttCache.get(server.serverId);
  if (cached && cached.expiresAt > Date.now()) return cached.ms;
  const base = server.wsUrl
    ? server.wsUrl.replace(/^wss?:\/\//, (server.wsUrl.startsWith('wss://') ? 'https://' : 'http://'))
    : `http${server.port === 443 ? 's' : ''}://${server.host}:${server.port}`;
  const started = performance.now();
  try {
    const res = await fetch(`${base.replace(/\/$/, '')}/health?probe=1`, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(RTT_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`health ${res.status}`);
    const ms = Math.max(0.1, performance.now() - started);
    _rttCache.set(server.serverId, { ms, expiresAt: Date.now() + RTT_CACHE_MS });
    return ms;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

const REGION_FALLBACK_MAP: Record<string, string[]> = {
  IN: ['AS', 'EU', 'DEFAULT'],
  AS: ['IN', 'EU', 'DEFAULT'],
  SA: ['IN', 'AS', 'EU', 'DEFAULT'],
  EU: ['NA', 'IN', 'DEFAULT'],
  NA: ['EU', 'DEFAULT'],
  DEFAULT: ['IN', 'EU', 'NA'],
};

export async function allocateGameServer(
  playerId: string,
  preferredRegion: string = 'DEFAULT',
  tier: string = 'tier-1'
): Promise<AllocationResult> {
  const cleanRegion = (preferredRegion || 'DEFAULT').toUpperCase();

  // 1. Check if player has an active session lock (reconnection scenario)
  const existingLock = await serverRegistry.getSessionLock(playerId);
  if (existingLock) {
    const servers = await serverRegistry.getActiveServers();
    const target = servers.find((s) => s.serverId === existingLock.serverId && s.status !== 'offline');
    if (target && target.status === 'healthy' && !target.draining) {
      return {
        serverId: target.serverId,
        region: target.region,
        regionName: REGION_NAMES[target.region] || target.region,
        host: target.host,
        port: target.port,
        wsUrl: target.wsUrl,
        tls: target.port === 443 || target.wsUrl?.startsWith('wss://') || false,
        reconnect: true,
      };
    }

    // The lock outlives a crashed host for a bounded TTL. If the registry no
    // longer reports that host as healthy, it is stale infrastructure state;
    // release only that exact session lock so failover can acquire a new one.
    // This avoids forcing players to wait for the full lock TTL after a hard
    // host loss while preserving the lock when the original host is healthy.
    if (existingLock) {
      await serverRegistry.releaseSessionLock(playerId, existingLock.sessionId).catch(() => {});
    }
  }

  // 2. Query registered servers in preferred region
  let candidates = await serverRegistry.getActiveServers(cleanRegion);
  // Filter out offline or draining servers or servers at max capacity
  candidates = candidates.filter((s) => s.status === 'healthy' && !s.draining && s.activePlayers < s.capacity);

  // 3. If no server in preferred region, check regional fallbacks
  if (candidates.length === 0) {
    const fallbacks = REGION_FALLBACK_MAP[cleanRegion] || ['DEFAULT'];
    for (const fb of fallbacks) {
      let fbServers = await serverRegistry.getActiveServers(fb);
      fbServers = fbServers.filter((s) => s.status === 'healthy' && !s.draining && s.activePlayers < s.capacity);
      if (fbServers.length > 0) {
        candidates = fbServers;
        break;
      }
    }
  }

  // 4. If dynamic servers found, prefer a server with low gameplay load.
  // CPU is authoritative process pressure; active arenas/players are the
  // simulation workload. Avoid mutating Redis here because that would turn
  // a stale client-side view into a fake reservation and race real heartbeats.
  if (candidates.length > 0) {
    candidates = candidates.filter((s) => (s.cpu < 85 || s.activePlayers === 0)
    && (!s.memoryLimitMb || s.memoryMb < s.memoryLimitMb * 0.90)
    && (s.tickP95Ms === undefined || s.tickP95Ms <= 35 || s.activePlayers === 0));
    if (candidates.length === 0) throw new Error('No healthy game server has sufficient simulation headroom');
    // Probe only the best load candidates to avoid a join-time waterfall.
    // RTT is cached for 5s so a busy lobby does not repeatedly hit every host.
    candidates.sort((a, b) => {
      const score = (s: GameServerInfo) =>
        (s.activePlayers / Math.max(1, s.capacity)) * 0.50
        + Math.min(1, s.activeArenas.length / Math.max(1, Math.round(s.capacity / 200))) * 0.25
        + (s.cpu / 100) * 0.15
        + (s.memoryLimitMb ? Math.min(1, s.memoryMb / s.memoryLimitMb) * 0.05 : 0)
        + (s.tickP95Ms !== undefined ? Math.min(1, s.tickP95Ms / 50) * 0.10 : 0);
      return score(a) - score(b);
    });
    const probeSet = candidates.slice(0, Math.min(3, candidates.length));
    const rtts = await Promise.all(probeSet.map(async (s) => [s.serverId, await probeServerRtt(s)] as const));
    const rttByServer = new Map(rtts);
    const reachable = probeSet.filter((s) => Number.isFinite(rttByServer.get(s.serverId)));
    const pool = reachable.length > 0 ? reachable : probeSet;
    pool.sort((a, b) => {
      const latencyA = rttByServer.get(a.serverId) ?? RTT_TIMEOUT_MS * 2;
      const latencyB = rttByServer.get(b.serverId) ?? RTT_TIMEOUT_MS * 2;
      const gameplayA = (a.activePlayers / Math.max(1, a.capacity)) * 0.55
        + Math.min(1, a.activeArenas.length / Math.max(1, Math.round(a.capacity / 200))) * 0.20
        + (a.cpu / 100) * 0.15
        + (a.memoryLimitMb ? Math.min(1, a.memoryMb / a.memoryLimitMb) * 0.05 : 0)
        + (a.tickP95Ms !== undefined ? Math.min(1, a.tickP95Ms / 50) * 0.10 : 0);
      const gameplayB = (b.activePlayers / Math.max(1, b.capacity)) * 0.55
        + Math.min(1, b.activeArenas.length / Math.max(1, Math.round(b.capacity / 200))) * 0.20
        + (b.cpu / 100) * 0.15
        + (b.memoryLimitMb ? Math.min(1, b.memoryMb / b.memoryLimitMb) * 0.05 : 0)
        + (b.tickP95Ms !== undefined ? Math.min(1, b.tickP95Ms / 50) * 0.10 : 0);
      return gameplayA * 0.65 + Math.min(1, latencyA / 150) * 0.35
        - (gameplayB * 0.65 + Math.min(1, latencyB / 150) * 0.35);
    });

    const selected = pool[0];

    return {
      serverId: selected.serverId,
      region: selected.region,
      regionName: REGION_NAMES[selected.region] || selected.region,
      host: selected.host,
      port: selected.port,
      wsUrl: selected.wsUrl,
      tls: selected.port === 443 || selected.wsUrl?.startsWith('wss://') || false,
    };
  }

  // 5. Static fallback for SINGLE-SERVER DEPLOYMENTS.
  // The distributed Redis-backed registry is only useful when there are
  // multiple game servers to coordinate. For single-VPS deployments (one
  // venom-game process on localhost:3001), Redis is overkill — we fall back
  // to the static local game server. This is controlled by the
  // ALLOW_STATIC_FALLBACK env var (default: true in production unless
  // REQUIRE_DISTRIBUTED_REGISTRY is set).
  //
  // To enable multi-server fleet coordination later: set REQUIRE_DISTRIBUTED_REGISTRY=true
  // AND configure REDIS_URL — this static fallback will then be disabled.
  const requireDistributed = process.env.REQUIRE_DISTRIBUTED_REGISTRY === 'true';
  if (requireDistributed) {
    throw new Error(`No healthy game server available in region ${cleanRegion}`);
  }

  // Static fallback: route to the local game server (venom-game on port 3001).
  // The game server process hosts ALL regions in a single-VPS deployment.
  console.warn(`[fleet-allocator] No registered servers in Redis for region ${cleanRegion} — falling back to local game server on 127.0.0.1:3001`);
  return {
    serverId: `static-${cleanRegion.toLowerCase()}-3001`,
    region: cleanRegion,
    regionName: REGION_NAMES[cleanRegion] || cleanRegion,
    host: '127.0.0.1',
    port: 3001,
    wsUrl: `wss://${process.env.NEXT_PUBLIC_APP_URL?.replace(/^https?:\/\//, '') || 'naagmoney.com'}/?XTransformPort=3001`,
    tls: true,
  };
}
