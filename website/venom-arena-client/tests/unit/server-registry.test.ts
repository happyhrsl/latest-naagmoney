import { describe, test, expect, beforeEach } from 'bun:test';
import { serverRegistry, type GameServerInfo } from '@/lib/server-registry';

describe('ServerRegistry: Distributed Fleet Coordination', () => {
  const dummyServerA: GameServerInfo = {
    serverId: 'test-gs-in-01',
    region: 'IN',
    host: 'in-01.game.naagmoney.com',
    port: 3001,
    wsUrl: 'wss://in-01.game.naagmoney.com',
    status: 'healthy',
    capacity: 500,
    activePlayers: 50,
    activeArenas: ['tier-1:IN'],
    cpu: 15,
    memoryMb: 120,
    lastHeartbeat: Date.now(),
    version: '1.0.0',
    draining: false,
    startedAt: Date.now(),
  };

  const dummyServerB: GameServerInfo = {
    serverId: 'test-gs-eu-01',
    region: 'EU',
    host: 'eu-01.game.naagmoney.com',
    port: 3002,
    wsUrl: 'wss://eu-01.game.naagmoney.com',
    status: 'healthy',
    capacity: 500,
    activePlayers: 120,
    activeArenas: ['tier-1:EU'],
    cpu: 25,
    memoryMb: 140,
    lastHeartbeat: Date.now(),
    version: '1.0.0',
    draining: false,
    startedAt: Date.now(),
  };

  test('registers and queries active servers by region', async () => {
    await serverRegistry.registerServer(dummyServerA);
    await serverRegistry.registerServer(dummyServerB);

    const inServers = await serverRegistry.getActiveServers('IN');
    expect(inServers.some((s) => s.serverId === 'test-gs-in-01')).toBe(true);
    expect(inServers.some((s) => s.serverId === 'test-gs-eu-01')).toBe(false);

    const euServers = await serverRegistry.getActiveServers('EU');
    expect(euServers.some((s) => s.serverId === 'test-gs-eu-01')).toBe(true);
    expect(euServers.some((s) => s.serverId === 'test-gs-in-01')).toBe(false);

    const allServers = await serverRegistry.getActiveServers();
    expect(allServers.length).toBeGreaterThanOrEqual(2);
  });

  test('single-owner arena claim enforces exclusive ownership', async () => {
    const arenaId = 'tier-1:IN:999';
    // Server A claims it
    const claim1 = await serverRegistry.claimArenaOwnership(arenaId, 'test-gs-in-01', 10);
    expect(claim1).toBe(true);

    // Server B tries to claim the same live arena -> REJECTED
    const claim2 = await serverRegistry.claimArenaOwnership(arenaId, 'test-gs-in-02', 10);
    expect(claim2).toBe(false);

    // Server A renews -> OK
    const claimRenew = await serverRegistry.claimArenaOwnership(arenaId, 'test-gs-in-01', 10);
    expect(claimRenew).toBe(true);

    // Server A releases arena
    await serverRegistry.releaseArenaOwnership(arenaId, 'test-gs-in-01');

    // Server B can now claim it
    const claim3 = await serverRegistry.claimArenaOwnership(arenaId, 'test-gs-in-02', 10);
    expect(claim3).toBe(true);
  });

  test('distributed session lock prevents duplicate concurrent logins', async () => {
    const playerId = 'player-fraud-test-123';
    const session1 = 'conn-uuid-1';
    const session2 = 'conn-uuid-2';

    // Player joins on Host 1
    const lock1 = await serverRegistry.acquireSessionLock(playerId, session1, 'test-gs-in-01', 'tier-1:IN', 10);
    expect(lock1.acquired).toBe(true);

    // Player attempts concurrent login from another browser tab on Host 2 -> REJECTED
    const lock2 = await serverRegistry.acquireSessionLock(playerId, session2, 'test-gs-eu-01', 'tier-1:EU', 10);
    expect(lock2.acquired).toBe(false);
    expect(lock2.existingSession?.serverId).toBe('test-gs-in-01');

    // Same session reconnects on Host 1 -> ALLOWED
    const lockReconnect = await serverRegistry.acquireSessionLock(playerId, session1, 'test-gs-in-01', 'tier-1:IN', 10);
    expect(lockReconnect.acquired).toBe(true);

    // Clean disconnect releases lock
    await serverRegistry.releaseSessionLock(playerId, session1);
    const postRelease = await serverRegistry.getSessionLock(playerId);
    expect(postRelease).toBeNull();
  });

  test('graceful draining marks server status and prevents new assignments', async () => {
    await serverRegistry.setDraining('test-gs-in-01', true);
    const servers = await serverRegistry.getActiveServers('IN');
    const drained = servers.find((s) => s.serverId === 'test-gs-in-01');
    expect(drained?.draining).toBe(true);
    expect(drained?.status).toBe('draining');

    // Reset back
    await serverRegistry.setDraining('test-gs-in-01', false);
  });
});
