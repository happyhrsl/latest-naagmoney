import { describe, test, expect, beforeEach } from 'bun:test';
import { allocateGameServer } from '@/lib/fleet-allocator';
import { serverRegistry, type GameServerInfo } from '@/lib/server-registry';

describe('FleetAllocator: Matchmaking & Load Balancing', () => {
  beforeEach(async () => {
    // Register two hosts in ASIA / IN with different loads
    const hostA: GameServerInfo = {
      serverId: 'alloc-in-heavy',
      region: 'IN',
      host: 'in-heavy.naagmoney.com',
      port: 3001,
      wsUrl: 'wss://in-heavy.naagmoney.com',
      status: 'healthy',
      capacity: 500,
      activePlayers: 450, // 90% full
      activeArenas: ['tier-1:IN'],
      cpu: 70,
      memoryMb: 400,
      lastHeartbeat: Date.now(),
      version: '1.0.0',
      draining: false,
      startedAt: Date.now(),
    };

    const hostB: GameServerInfo = {
      serverId: 'alloc-in-light',
      region: 'IN',
      host: 'in-light.naagmoney.com',
      port: 3002,
      wsUrl: 'wss://in-light.naagmoney.com',
      status: 'healthy',
      capacity: 500,
      activePlayers: 100, // 20% full
      activeArenas: ['tier-1:IN:2'],
      cpu: 20,
      memoryMb: 150,
      lastHeartbeat: Date.now(),
      version: '1.0.0',
      draining: false,
      startedAt: Date.now(),
    };

    await serverRegistry.registerServer(hostA);
    await serverRegistry.registerServer(hostB);
  });

  test('allocates least-loaded game server in player region', async () => {
    const allocation = await allocateGameServer('player-alloc-test-1', 'IN', 'tier-1');
    expect(allocation.serverId).toBe('alloc-in-light');
    expect(allocation.host).toBe('in-light.naagmoney.com');
    expect(allocation.port).toBe(3002);
    expect(allocation.wsUrl).toBe('wss://in-light.naagmoney.com');
    expect(allocation.tls).toBe(true);
  });

  test('skips draining servers regardless of player load', async () => {
    await serverRegistry.setDraining('alloc-in-light', true);

    const allocation = await allocateGameServer('player-alloc-test-2', 'IN', 'tier-1');
    expect(allocation.serverId).toBe('alloc-in-heavy');

    await serverRegistry.setDraining('alloc-in-light', false);
  });

  test('reconnect affinity routes player to active session host', async () => {
    const playerId = 'player-reconnect-session-affinity';
    // Acquire session on hostA
    await serverRegistry.acquireSessionLock(playerId, 'session-123', 'alloc-in-heavy', 'tier-1:IN', 20);

    const allocation = await allocateGameServer(playerId, 'IN', 'tier-1');
    // Even though hostB is lighter, player is actively inside hostA
    expect(allocation.serverId).toBe('alloc-in-heavy');
    expect(allocation.reconnect).toBe(true);

    await serverRegistry.releaseSessionLock(playerId, 'session-123');
  });

  test('clears stale reconnect lock when its host is no longer healthy', async () => {
    const playerId = 'player-reconnect-stale-lock';
    await serverRegistry.acquireSessionLock(playerId, 'session-stale', 'alloc-dead-host', 'tier-1:IN', 20);

    const allocation = await allocateGameServer(playerId, 'IN', 'tier-1');
    expect(allocation.serverId).toBe('alloc-in-light');
    expect(allocation.reconnect).not.toBe(true);

    const lock = await serverRegistry.getSessionLock(playerId);
    expect(lock).toBeNull();
  });

  test('falls back gracefully to static configuration if no dynamic servers in region', async () => {
    const allocation = await allocateGameServer('player-alloc-test-unknown', 'NONEXISTENT_REGION', 'tier-1');
    expect(allocation.host).toBeDefined();
    expect(allocation.port).toBeDefined();
  });
});
