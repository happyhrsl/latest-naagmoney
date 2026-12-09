/**
 * NaagMoney — Distributed Server Registry & Fleet Coordination
 * 
 * Provides real-time server discovery, dynamic capacity reporting,
 * distributed arena ownership locks, and player session isolation across
 * multi-process and multi-host fleets.
 * 
 * Backed by Redis. Development can use the in-memory registry, but production
 * distributed mode fails closed: Redis loss must never silently turn multi-host
 * ownership/session coordination into process-local state.
 */

import Redis from 'ioredis';

export interface GameServerInfo {
  serverId: string;
  region: string;
  host: string;
  port: number;
  wsUrl?: string;
  status: 'healthy' | 'draining' | 'offline';
  capacity: number;
  activePlayers: number;
  activeArenas: string[];
  cpu: number;
  memoryMb: number;
  memoryLimitMb?: number;
  tickP95Ms?: number;
  lastHeartbeat: number;
  version: string;
  draining: boolean;
  startedAt: number;
}

export interface PlayerSessionLock {
  playerId: string;
  sessionId: string;
  serverId: string;
  arenaId: string;
  acquiredAt: number;
  expiresAt: number;
}

const HEARTBEAT_TTL_SEC = 15;
const ARENA_OWNER_TTL_SEC = 30;
const SESSION_LOCK_TTL_SEC = 15;

class ServerRegistry {
  private redis: Redis | null = null;
  private isRedisConnected = false;
  private localServers = new Map<string, GameServerInfo>();
  private localArenaOwners = new Map<string, { serverId: string; expiresAt: number }>();
  private localSessions = new Map<string, PlayerSessionLock>();
  private reconnectLogged = false;
  private readonly requireDistributed = process.env.NODE_ENV === 'production'
    || process.env.REQUIRE_DISTRIBUTED_REGISTRY === 'true';

  constructor() {
    this.initRedis();
  }

  public isReady(): boolean {
    return !this.requireDistributed || this.isRedisConnected;
  }

  private requireRedis(operation: string): Redis {
    if (!this.requireDistributed) {
      throw new Error('Redis required only when distributed production mode is enabled');
    }
    if (!this.redis || !this.isRedisConnected) {
      throw new Error(`Distributed registry unavailable during ${operation}`);
    }
    return this.redis;
  }

  private initRedis(): void {
    const redisUrl = process.env.REDIS_URL || process.env.UPSTASH_REDIS_URL;
    if (!redisUrl) {
      if (this.requireDistributed) {
        throw new Error('[ServerRegistry] FATAL: REDIS_URL is required in production/distributed mode.');
      }
      if (!this.reconnectLogged) {
        console.log('[ServerRegistry] REDIS_URL not configured — using in-memory registry (development only).');
        this.reconnectLogged = true;
      }
      return;
    }

    try {
      this.redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        enableReadyCheck: true,
        connectTimeout: 4000,
        retryStrategy(times) {
          return Math.min(times * 1000, 10000);
        },
      });

      // ioredis emits "connect" before authentication/readiness checks complete.
      // Fleet readiness must only become true after the client reaches "ready".
      this.redis.on('connect', () => {
        this.isRedisConnected = false;
      });

      this.redis.on('ready', () => {
        this.isRedisConnected = true;
        console.log('[ServerRegistry] Redis fleet coordination backbone is ready.');
      });

      this.redis.on('error', (err) => {
        this.isRedisConnected = false;
        if (this.requireDistributed) {
          console.error('[ServerRegistry] Redis connection degraded — distributed operations are FAIL-CLOSED:', err.message);
        } else if (!this.reconnectLogged) {
          console.warn('[ServerRegistry] Redis unavailable; development may use the local registry:', err.message);
          this.reconnectLogged = true;
        }
      });

      this.redis.on('close', () => {
        this.isRedisConnected = false;
      });
    } catch (err: any) {
      console.warn('[ServerRegistry] Failed to initialize Redis client:', err.message);
      this.isRedisConnected = false;
    }
  }

  public isDistributed(): boolean {
    return this.isRedisConnected && this.redis !== null;
  }

  /**
   * Register or update game server heartbeat in fleet registry.
   */
  public async registerServer(info: GameServerInfo): Promise<void> {
    info.lastHeartbeat = Date.now();
    this.localServers.set(info.serverId, { ...info });
    if (this.requireDistributed) {
      const redis = this.requireRedis('server heartbeat');
      const key = `naagmoney:fleet:servers:${info.serverId}`;
      const payload = JSON.stringify(info);
      const pipeline = redis.pipeline();
      pipeline.set(key, payload, 'EX', HEARTBEAT_TTL_SEC);
      pipeline.sadd('naagmoney:fleet:all_servers', info.serverId);
      pipeline.sadd(`naagmoney:fleet:region:${info.region.toUpperCase()}`, info.serverId);
      pipeline.expire('naagmoney:fleet:all_servers', HEARTBEAT_TTL_SEC * 2);
      pipeline.expire(`naagmoney:fleet:region:${info.region.toUpperCase()}`, HEARTBEAT_TTL_SEC * 2);
      await pipeline.exec();
      return;
    }

    if (this.isRedisConnected && this.redis) {
      try {
        const key = `naagmoney:fleet:servers:${info.serverId}`;
        const payload = JSON.stringify(info);
        const pipeline = this.redis.pipeline();
        pipeline.set(key, payload, 'EX', HEARTBEAT_TTL_SEC);
        pipeline.sadd('naagmoney:fleet:all_servers', info.serverId);
        pipeline.sadd(`naagmoney:fleet:region:${info.region.toUpperCase()}`, info.serverId);
        pipeline.expire('naagmoney:fleet:all_servers', HEARTBEAT_TTL_SEC * 2);
        pipeline.expire(`naagmoney:fleet:region:${info.region.toUpperCase()}`, HEARTBEAT_TTL_SEC * 2);
        await pipeline.exec();
      } catch (err: any) {
        if (this.requireDistributed) throw new Error(`Distributed registry heartbeat failed: ${err.message}`);
        console.warn(`[ServerRegistry] Failed to update Redis for ${info.serverId}:`, err.message);
      }
    }
  }

  /**
   * Mark a server as draining so matchmaker stops assigning new players.
   */
  public async setDraining(serverId: string, draining: boolean): Promise<void> {
    const s = this.localServers.get(serverId);
    if (s) {
      s.draining = draining;
      s.status = draining ? 'draining' : 'healthy';
      await this.registerServer(s);
    }
  }

  /**
   * Unregister server upon graceful shutdown.
   */
  public async unregisterServer(serverId: string, region: string): Promise<void> {
    this.localServers.delete(serverId);
    if (this.isRedisConnected && this.redis) {
      try {
        const pipeline = this.redis.pipeline();
        pipeline.del(`naagmoney:fleet:servers:${serverId}`);
        pipeline.srem('naagmoney:fleet:all_servers', serverId);
        pipeline.srem(`naagmoney:fleet:region:${region.toUpperCase()}`, serverId);
        await pipeline.exec();
        console.log(`[ServerRegistry] Cleanly unregistered server ${serverId} from fleet.`);
      } catch (err: any) {
        console.warn(`[ServerRegistry] Error unregistering ${serverId}:`, err.message);
      }
    }
  }

  /**
   * Query all healthy active servers in a region (or all regions if unspecified).
   */
  public async getActiveServers(region?: string): Promise<GameServerInfo[]> {
    const now = Date.now();
    const staleThreshold = HEARTBEAT_TTL_SEC * 1000;

    if (this.requireDistributed) {
      const redis = this.requireRedis('server discovery');
      try {
        const serverIds = region
          ? await redis.smembers(`naagmoney:fleet:region:${region.toUpperCase()}`)
          : await redis.smembers('naagmoney:fleet:all_servers');
        if (!serverIds?.length) return [];

        const rawList = await redis.mget(serverIds.map((id) => `naagmoney:fleet:servers:${id}`));
        const result: GameServerInfo[] = [];
        for (const raw of rawList) {
          if (!raw) continue;
          try {
            const s: GameServerInfo = JSON.parse(raw);
            if (now - s.lastHeartbeat <= staleThreshold && s.status === 'healthy' && !s.draining) {
              result.push(s);
            }
          } catch {}
        }
        return result;
      } catch (err: any) {
        throw new Error(`Distributed server discovery failed: ${err.message}`);
      }
    }

    if (this.requireDistributed) return [];

    const cleanRegion = region ? region.toUpperCase() : null;
    return Array.from(this.localServers.values())
      .filter((s) => now - s.lastHeartbeat <= staleThreshold)
      .filter((s) => !cleanRegion || s.region.toUpperCase() === cleanRegion)
      .filter((s) => s.status === 'healthy' && !s.draining)
      .map((s) => ({ ...s }));
  }

  /**
   * Single-Owner Arena Claim (P0-FLEET-OWNERSHIP):
   * Ensures that two independent game servers never believe they both own the same live arena.
   */
  public async claimArenaOwnership(
    arenaId: string,
    serverId: string,
    ttlSeconds = ARENA_OWNER_TTL_SEC
  ): Promise<boolean> {
    if (this.requireDistributed) {
      const redis = this.requireRedis('arena ownership claim');
      const key = `naagmoney:fleet:arenas:${arenaId}`;
      try {
        const res = await redis.set(key, serverId, 'EX', ttlSeconds, 'NX');
        if (res === 'OK') return true;
        // Refresh only if this server still owns the exact Redis key.
        // GET + EXPIRE is racy: the key can expire and be acquired by another
        // server between those commands, causing the old owner to extend the
        // new owner's lease.
        const refreshLua = `
          local current = redis.call("get", KEYS[1])
          if current ~= ARGV[1] then return 0 end
          redis.call("expire", KEYS[1], ARGV[2])
          return 1
        `;
        const refreshed = await redis.eval(refreshLua, 1, key, serverId, String(ttlSeconds));
        return Number(refreshed) === 1;
      } catch (err: any) {
        console.warn(`[ServerRegistry] Redis arena claim failed for ${arenaId}:`, err.message);
        return false;
      }
    }

    const now = Date.now();
    const existing = this.localArenaOwners.get(arenaId);
    if (!existing || existing.expiresAt < now || existing.serverId === serverId) {
      this.localArenaOwners.set(arenaId, { serverId, expiresAt: now + ttlSeconds * 1000 });
      return true;
    }
    return false;
  }

  /**
   * Release arena ownership when arena closes.
   */
  public async releaseArenaOwnership(arenaId: string, serverId: string): Promise<void> {
    const key = `naagmoney:fleet:arenas:${arenaId}`;
    if (this.isRedisConnected && this.redis) {
      try {
        const luaRelease = `
          if redis.call("get", KEYS[1]) == ARGV[1] then
            return redis.call("del", KEYS[1])
          else
            return 0
          end
        `;
        await this.redis.eval(luaRelease, 1, key, serverId);
      } catch {}
    }
    const local = this.localArenaOwners.get(arenaId);
    if (local && local.serverId === serverId) {
      this.localArenaOwners.delete(arenaId);
    }
  }

  /**
   * Acquire Distributed Session Lock (P0-CONCURRENT-LOGIN-PROTECTION):
   * Prevents a player from joining multiple cash matches simultaneously across hosts.
   */
  public async acquireSessionLock(
    playerId: string,
    sessionId: string,
    serverId: string,
    arenaId: string,
    ttlSeconds = SESSION_LOCK_TTL_SEC
  ): Promise<{ acquired: boolean; existingSession?: PlayerSessionLock }> {
    const lockKey = `naagmoney:fleet:sessions:${playerId}`;
    const now = Date.now();
    const newLock: PlayerSessionLock = {
      playerId, sessionId, serverId, arenaId,
      acquiredAt: now, expiresAt: now + ttlSeconds * 1000,
    };

    if (this.requireDistributed) {
      const redis = this.requireRedis('session lock acquisition');
      try {
        const res = await redis.set(lockKey, JSON.stringify(newLock), 'EX', ttlSeconds, 'NX');
        if (res === 'OK') return { acquired: true };
        const refreshLua = `
          local val = redis.call("get", KEYS[1])
          if not val then return 0 end
          local data = cjson.decode(val)
          if data.sessionId ~= ARGV[1] then return 0 end
          data.expiresAt = tonumber(ARGV[2])
          redis.call("set", KEYS[1], cjson.encode(data), "EX", ARGV[3])
          return 1
        `;
        // The same-session refresh must be atomic with the ownership check.
        // Otherwise the lock can expire after GET, be acquired by another
        // session, and then be overwritten by the stale session's SET.
        const refreshed = await redis.eval(
          refreshLua,
          1,
          lockKey,
          sessionId,
          String(newLock.expiresAt),
          String(ttlSeconds),
        );
        if (Number(refreshed) === 1) return { acquired: true };

        const existingRaw = await redis.get(lockKey);
        if (!existingRaw) return { acquired: false };
        try {
          const existing: PlayerSessionLock = JSON.parse(existingRaw);
          return { acquired: false, existingSession: existing };
        } catch {
          return { acquired: false };
        }
      } catch (err: any) {
        console.warn(`[ServerRegistry] Session lock error for player ${playerId}:`, err.message);
        return { acquired: false };
      }
    }

    const local = this.localSessions.get(playerId);
    if (!local || local.expiresAt < now || local.sessionId === sessionId) {
      this.localSessions.set(playerId, newLock);
      return { acquired: true };
    }
    return { acquired: false, existingSession: local };
  }

  /**
   * Refresh session lock heartbeat while player is actively connected.
   */
  public async refreshSessionLock(
    playerId: string,
    sessionId: string,
    ttlSeconds = SESSION_LOCK_TTL_SEC
  ): Promise<boolean> {
    const lockKey = `naagmoney:fleet:sessions:${playerId}`;
    if (this.requireDistributed) {
      const redis = this.requireRedis('session lock refresh');
      try {
        const refreshLua = `
        local val = redis.call("get", KEYS[1])
        if not val then return 0 end
        local data = cjson.decode(val)
        if data.sessionId ~= ARGV[1] then return 0 end
        data.expiresAt = tonumber(ARGV[2])
        redis.call("set", KEYS[1], cjson.encode(data), "EX", ARGV[3])
        return 1
      `;
      const refreshed = await redis.eval(
        refreshLua,
        1,
        lockKey,
        sessionId,
        String(Date.now() + ttlSeconds * 1000),
        String(ttlSeconds),
      );
      return Number(refreshed) === 1;
      } catch {
        return false;
      }
    }
    const local = this.localSessions.get(playerId);
    if (local && local.sessionId === sessionId) {
      local.expiresAt = Date.now() + ttlSeconds * 1000;
      return true;
    }
    return false;
  }

  /**
   * Release session lock on match exit or disconnect.
   */
  public async releaseSessionLock(playerId: string, sessionId: string): Promise<void> {
    const lockKey = `naagmoney:fleet:sessions:${playerId}`;
    if (this.requireDistributed) {
      const redis = this.requireRedis('session lock release');
      try {
        const luaSessionRelease = `
          local val = redis.call("get", KEYS[1])
          if val then
            local data = cjson.decode(val)
            if data.sessionId == ARGV[1] then
              return redis.call("del", KEYS[1])
            end
          end
          return 0
        `;
        await redis.eval(luaSessionRelease, 1, lockKey, sessionId);
      } catch {}
      return;
    }
    const local = this.localSessions.get(playerId);
    if (local && local.sessionId === sessionId) this.localSessions.delete(playerId);
  }
}

// Export the class for isolated configuration/invariant tests. Production code uses the singleton below.
export { ServerRegistry };

// Export singleton instance
export const serverRegistry = new ServerRegistry();
