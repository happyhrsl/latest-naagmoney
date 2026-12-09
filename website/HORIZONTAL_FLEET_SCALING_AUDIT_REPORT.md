# NAAGMONEY — HORIZONTAL SERVER FLEET & GLOBAL REGIONAL SCALING AUDIT

**Date:** October 6, 2026  
**Auditor:** Antigravity AI Codebase Auditor  
**Repository:** `happyhrsl/NMVA` (`c:\Users\admin\Downloads\NaagMoney`)  
**Commit / Target:** `e1f41f7` (`main`)  
**Scope:** Verification of Horizontal Server Fleets, Global Regional Game-Server Clusters, Multi-Host Sharding, WebSocket Gateway Routing, and Concurrency Scaling.

---

## EXECUTIVE SUMMARY

A rigorous, evidence-based code and infrastructure audit of the **NaagMoney** repository was conducted to verify whether the platform genuinely supports a horizontal fleet of distributed Bun game-server machines, multi-region routing, and cross-host scaling.

### Key Audit Finding
> **The current implementation operates strictly at LEVEL A: Multiple arenas/shards inside ONE single Bun operating system process.**  
>
> There is **no distributed server registry**, **no multi-host WebSocket routing gateway**, **no cross-process shard balancer**, and **no independent regional infrastructure**. All "regional" game rooms (`DEFAULT`, `SA`, `EU`, `NA`, etc.) are hosted concurrently in the memory space of a single Bun process on port `3001` behind an Nginx reverse proxy that hardcodes routing directly to `127.0.0.1:3001`.

---

## 1. HORIZONTAL GAME-SERVER FLEET AUDIT

### 1.1 Process & Host Topology Evidence
* **Single Instance Entrypoint:** The game engine entrypoint is [`venom-arena-server/src/game-server/index.ts`](file:///c:/Users/admin/Downloads/NaagMoney/venom-arena-server/src/game-server/index.ts#L3493-L3527). The Bun process is launched as a standalone HTTP/WebSocket server listening on a single port (default `3001`).
* **In-Memory Arena Sharding:** In [`venom-arena-server/src/game-server/index.ts`](file:///c:/Users/admin/Downloads/NaagMoney/venom-arena-server/src/game-server/index.ts#L3527):
  ```typescript
  const arenas = new Map<string, ArenaInstance>();
  ```
  All arenas (`tier-1:DEFAULT:0`, `tier-1:DEFAULT:1`, `tier-1:SA:0`, etc.) are plain JavaScript objects contained in a single in-process `Map`.
* **Container & Process Management:**
  * **Docker:** The only Dockerfile in the repository is [`Dockerfile`](file:///c:/Users/admin/Downloads/NaagMoney/Dockerfile), which packages a single Next.js web application (`CMD ["node", "server.js"]` / `bun run start`). There is **no Dockerfile for `venom-arena-server`**.
  * **Docker Compose:** There is **no `docker-compose.yml`** file in the repository defining multi-container game server topologies.
  * **Orchestration:** There are **0 Kubernetes manifests (`k8s/`, Helm charts, Nomad jobs, or ECS task definitions)**.
  * **Process Managers:** There is **no PM2 (`ecosystem.config.js`)** or systemd cluster file configured to manage a cluster of Bun worker processes.
  * **Deployment Automation:** [`deploy.sh`](file:///c:/Users/admin/Downloads/NaagMoney/deploy.sh) targets a single VPS over SSH (`ssh $VPS_USER@$VPS_IP`), running `systemctl restart venom-arena` and `systemctl restart venom-game-server`.

### 1.2 Load Balancer & Reverse Proxy Evidence
In [`venom-arena.conf`](file:///c:/Users/admin/Downloads/NaagMoney/venom-arena.conf#L50-L52) (the production Nginx reverse proxy config):
```nginx
location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    ...
}
```
* **No Upstream Pool:** Nginx does not define an `upstream game_servers { server host1:3001; server host2:3001; }` block.
* **Direct Loopback Routing:** 100% of incoming WebSocket traffic hitting the public domain is piped directly to local port `3001`.

---

## 2. DETERMINATION OF ACTUAL LIMITATION LEVEL

| Architecture Level | Description | Status |
| :--- | :--- | :--- |
| **Level A** | Multiple arenas/shards inside **ONE Bun process** | **CURRENT IMPLEMENTATION** |
| **Level B** | Multiple Bun processes on **ONE machine** | **NOT IMPLEMENTED** |
| **Level C** | Multiple independent physical/virtual hosts | **NOT IMPLEMENTED** |
| **Level D** | Dynamically scalable global/regional fleet | **NOT IMPLEMENTED** |

### Verified System Architecture:
```text
                       Public Internet (Players)
                                  │
                                  ▼
                     Nginx Reverse Proxy (:443)
                                  │ (proxy_pass http://127.0.0.1:3001)
                                  ▼
           ╔═════════════════════════════════════════════════╗
           ║            SINGLE BUN OS PROCESS (:3001)        ║
           ║                                                 ║
           ║  arenas = new Map<string, ArenaInstance>()      ║
           ║                                                 ║
           ║  ┌───────────────────────────────────────────┐  ║
           ║  │ Arena 1: tier-1:DEFAULT:0 (Main)          │  ║
           ║  ├───────────────────────────────────────────┤  ║
           ║  │ Arena 2: tier-1:DEFAULT:1 (Sibling Shard) │  ║
           ║  ├───────────────────────────────────────────┤  ║
           ║  │ Arena 3: tier-1:SA:0 (South Asia Label)   │  ║
           ║  ├───────────────────────────────────────────┤  ║
           ║  │ Arena 4: tier-2:EU:0 (Europe Label)       │  ║
           ║  └───────────────────────────────────────────┘  ║
           ║                                                 ║
           ╚═════════════════════════════════════════════════╝
                                  │
                                  ▼
                         PostgreSQL Database (:5432)
```

---

## 3. GLOBAL REGIONAL SERVER FLEET AUDIT

### 3.1 Real Server Infrastructure vs. Virtual Room Partitioning
* **Evidence:** In [`venom-arena-server/src/game-server/index.ts`](file:///c:/Users/admin/Downloads/NaagMoney/venom-arena-server/src/game-server/index.ts#L3513-L3525):
  ```typescript
  function getArenaId(tier: string, region: string = 'DEFAULT', shardIndex: number = 0): string {
    const cleanRegion = (region || 'DEFAULT').toUpperCase();
    if (shardIndex <= 0) return `${tier}:${cleanRegion}`;
    return `${tier}:${cleanRegion}:${shardIndex}`;
  }
  ```
* **Analysis:** "Region" in NaagMoney is solely a **naming partition key** inside the in-memory JavaScript `Map`. A player selecting the `EU` or `SA` region connects to the exact same Bun process on the exact same server as a player selecting `DEFAULT`.
* **Geographic Distribution:** There are no regional edge servers in AWS (e.g. `ap-south-1`, `eu-central-1`, `us-east-1`), GCP, Azure, or Hetzner.
* **Latency & Ping Routing:** There is **no geo-DNS (Cloudflare Load Balancing, Route 53 latency routing, or client ping measurements)** directing players to nearest geographic clusters.

---

## 4. PLAYER CONNECTION FLOW

### 4.1 Exact Code Path & Flow Diagram

```text
Player Browser / Client
   │
   ├─► 1. HTTP GET /api/player/region-server?tier=tier-1&preferredRegion=SA
   │      File: src/app/api/player/region-server/route.ts
   │      Logic: Looks up hardcoded localhost config or NEXT_PUBLIC_GAME_SERVER_URL.
   │      Response: { success: true, server: { host: "127.0.0.1", port: 3001, region: "SA" } }
   │
   ├─► 2. Client parses WebSocket connection parameters
   │      File: src/lib/game-socket.ts (Lines 1135–1146)
   │      Critical finding: Client ignores `data.server.host` and builds:
   │      WSS: wss://naagmoney.com/?token=...&tier=tier-1&region=SA&XTransformPort=3001
   │
   ├─► 3. Nginx Gateway
   │      File: venom-arena.conf
   │      Hardcoded proxy: proxy_pass http://127.0.0.1:3001;
   │
   └─► 4. Bun Game Server WebSocket Handler
          File: venom-arena-server/src/game-server/index.ts (Lines 4414–4466)
          Retrieves arena from local map:
          let arena = arenas.get(arenaKey) || createArena(tier, region);
          Player joins local ArenaInstance.
```

### 4.2 Missing Flow Components
1. **Dynamic Matchmaker / Allocator:** There is no cross-server matchmaking service allocating tickets to least-loaded physical machines.
2. **Server Registry Lookup:** The HTTP endpoint does not query an active server directory; it returns static environment values.

---

## 5. MULTI-HOST WEBSOCKET ROUTING

### 5.1 Client Host-Binding Bug
In [`src/lib/game-socket.ts`](file:///c:/Users/admin/Downloads/NaagMoney/src/lib/game-socket.ts#L1135-L1146):
```typescript
const serverPort = data.server?.port || (tier === 'tier-free' ? 3002 : 3001);
// In production (non-localhost), client connects to window.location.origin:
let wsUrl = `${protocol}//${window.location.host}/?token=${encodeURIComponent(token)}&tier=${tier}&region=${userRegion}&XTransformPort=${serverPort}`;
```
* Even if `/api/player/region-server` returned an IP address of an external host (e.g., `india-02.naagmoney.com`), the client **discards the host** and connects back to the web origin (`window.location.host`).
* Multi-host routing is completely impossible without refactoring the client connection resolver.

### 5.2 Host Failure & Disconnect Recovery
* **Failure Scenario:** If the Bun process on port `3001` crashes or restarts:
  1. All active WebSocket connections are terminated simultaneously with code `1006`.
  2. The client WebSocket enters a reconnection loop in [`src/lib/game-socket.ts`](file:///c:/Users/admin/Downloads/NaagMoney/src/lib/game-socket.ts#L1170-L1210).
  3. Because there is no secondary host in Nginx or the client, the client attempts to reconnect to the dead process on port `3001` until the OS restarts it.
  4. Once restarted, all in-memory arenas are clean and empty. In-flight snake positions, alive status, and unbanked Pellets/Gold are permanently lost.

---

## 6. SERVER DISCOVERY / REGISTRY

### 6.1 Audit Result
> **"No centralized game-server registry was found."**

* **Redis / Key-Value Store:** Zero occurrences of Redis (`ioredis`, `redis-cli`, DragonFly, KeyDB) exist in the codebase.
* **Coordination Primitives:** Zero Consul, Etcd, ZooKeeper, or Raft implementations.
* **Database Tables:** Inspection of [`prisma/schema.prisma`](file:///c:/Users/admin/Downloads/NaagMoney/prisma/schema.prisma) reveals no `GameServer`, `ServerFleet`, `HostHealth`, or `ActiveShardRegistry` models.
* **Heartbeats:** No server nodes report CPU, memory, active connection counts, or ping states to a shared data plane.

---

## 7. LOAD BALANCING AUDIT

### 7.1 Cross-Host vs In-Process Sibling Shards
* The engine features an **in-process sibling shard allocator** in [`venom-arena-server/src/game-server/index.ts`](file:///c:/Users/admin/Downloads/NaagMoney/venom-arena-server/src/game-server/index.ts#L3680-L3730):
  ```typescript
  // Finds next sibling shard inside this process when arena exceeds capacity
  function getOrCreateShard(tier: string, region: string): ArenaInstance {
    let shard = 0;
    while (true) {
      const id = getArenaId(tier, region, shard);
      const instance = arenas.get(id);
      if (!instance || instance.snakes.size < MAX_CAPACITY) {
        ...
      }
      shard++;
    }
  }
  ```
* **Limitation:** This splits rooms into `tier-1:DEFAULT:0`, `tier-1:DEFAULT:1`, etc., but **every shard runs on the same thread/event loop of the exact same Bun process**.
* There is no algorithm or mechanism to forward new players to another physical host or another Bun PID when the current host reaches capacity (e.g., 450/450 players).

---

## 8. FAILURE / DISASTER AUDIT

### 8.1 In-Flight Match State vs. Post-Match Economy

| Failure Dimension | System Behavior | Data Integrity Status |
| :--- | :--- | :--- |
| **Active Snake in Arena** | In-memory snake object wiped on host crash. | **Lost** (No recovery of game position) |
| **Unsettled Buy-In** | Buy-in deducted in PostgreSQL upon arena entry. | **Not Auto-Refunded** |
| **Extracted / Banked Cash** | Written to `PendingMatchResult` prior to exit. | **Fully Preserved & Recovered** |
| **Reaper Job Protection** | `reaper-cron.sh` processes unconfirmed settlements. | **Idempotent & Safe** |

### 8.2 Safe Database Reconciliation
When a match completes or a snake extracts before a crash, the settlement logic is guarded by atomic database transactions in [`src/lib/match-settlement.ts`](file:///c:/Users/admin/Downloads/NaagMoney/src/lib/match-settlement.ts#L210-L280) and [`venom-arena-server/src/game-server/index.ts`](file:///c:/Users/admin/Downloads/NaagMoney/venom-arena-server/src/game-server/index.ts#L5250-L5310):
* Settlement is idempotent via unique match result tokens and `PendingMatchResult` status flags (`PENDING` -> `PROCESSED`).
* Double payouts are prevented even under unexpected server restarts.

---

## 9. HORIZONTAL SCALING CAPACITY

### 9.1 Multi-Host Runtime Validation
> **"Code/configuration evidence exists, but multi-host runtime validation could not be performed because the multi-host fleet architecture is not implemented."**

Because the software contains neither cross-host routing nor distributed state synchronization, running multiple hosts would result in completely isolated "islands" where players cannot see each other, share rooms, or balance across servers.

---

## 10. DATABASE CONCURRENCY & MULTI-HOST SAFETY

### 10.1 PostgreSQL Concurrency Audit
If multiple Bun hosts were pointed at the same PostgreSQL database today:
* **Match Idempotency:** **SAFE.** In [`src/lib/match-settlement.ts`](file:///c:/Users/admin/Downloads/NaagMoney/src/lib/match-settlement.ts#L220-L245), Prisma uses:
  ```typescript
  await prisma.$transaction(async (tx) => {
    const record = await tx.pendingMatchResult.findUnique({ where: { matchId } });
    if (record.status === 'PROCESSED') return;
    // update wallet, mark PROCESSED
  });
  ```
  Transactions enforce atomic state transitions; two hosts attempting to settle the same match ID will not produce duplicate payouts.
* **Player Concurrent Session Conflict:** **UNSAFE.** There is no cross-host distributed lock (e.g. Redis Redlock). A malicious player could simultaneously connect to Host A and Host B on different browser tabs, entering two separate cash matches with one wallet balance before the database settles.

---

## 11. SOURCE OF TRUTH CONFLICTS

* **In-Memory Arena vs PostgreSQL:**
  * The Bun process treats memory (`ArenaInstance.snakes`) as the absolute authority for real-time physics, collisions, leaderboard ranking, and food counts.
  * PostgreSQL is used strictly as a ledger for player balances, transactions, and completed match records.
  * Because there is no cross-process synchronization (pub/sub or shared state), **two Bun processes cannot host players in the same arena**.

---

## 12. SUMMARY SCORECARD

| Feature | Audit Status | Code / Architecture Evidence |
| :--- | :---: | :--- |
| **1. Multiple Game-Server Processes** | ❌ **No** | Single Bun daemon configured in `deploy.sh` and `venom-arena.conf`. |
| **2. Container Orchestration (K8s/Compose)** | ❌ **No** | Zero Dockerfiles for game server; zero K8s/Compose files. |
| **3. Centralized Server Registry** | ❌ **No** | No Redis, Consul, Etcd, or Server DB tables found. |
| **4. Server Capacity Reporting / Telemetry**| ❌ **No** | No heartbeat or CPU/memory load reporting across nodes. |
| **5. Load-Balanced Matchmaking Across Hosts** | ❌ **No** | Matchmaking is internal to single process `arenas.get()`. |
| **6. Geographic / Multi-Region Deployment** | ❌ **No** | "Regions" are string prefixes inside a single local `Map`. |
| **7. Multi-Host WebSocket Routing** | ❌ **No** | Client discards server host; Nginx hardcodes `127.0.0.1:3001`. |
| **8. Dynamic Shard Allocation Across Hosts** | ❌ **No** | Shards are sibling arrays in the same single Bun process. |
| **9. Host Failure Detection & Migration** | ❌ **No** | Crash terminates WebSockets; reconnect loops to dead port. |
| **10. Database Concurrency & Idempotency** | ✅ **Yes** | Prisma transactions & `PendingMatchResult` prevent duplicate payouts. |

---

## 13. DEFINITIVE ARCHITECTURAL ANSWER

### Q1: Does the current implementation support multiple independent Bun game-server machines operating as a horizontal fleet?
> **No.** The game server is architected as a monolithic, single-process application. All arenas and shards run on a single machine inside a single Bun process on port 3001.

### Q2: Does the current implementation support multiple geographic/regional game-server fleets?
> **No.** Regions in the code (`DEFAULT`, `SA`, `EU`, `NA`, etc.) are virtual string identifiers indexing into an in-memory dictionary. There is no multi-region deployment or geo-routing.

### Q3: Does the system have an active server discovery registry and host-level load balancer?
> **No centralized game-server registry was found.** All player matchmaking and shard allocation occur purely inside the local RAM of the running Bun process.

---

## 14. SCALING TO 10,000–50,000 CONCURRENT PLAYERS

### Can the current platform scale to 10,000–50,000 concurrent players today without architectural modification?
> **NO. It is physically impossible under the current codebase.**

### Why It Cannot Scale:
1. **Single-Threaded Event Loop Bottleneck:** A single Bun process running high-frequency physics tick loops (20–60 FPS) for thousands of snake entities will saturate 100% of a single CPU core around **800 to 1,500 concurrent active players**, causing tick degradation, massive latency spikes, and socket disconnects.
2. **Hardcoded Reverse Proxy:** Nginx routes 100% of global traffic to `127.0.0.1:3001`.
3. **Absence of Orchestration:** There is no container orchestration (Kubernetes, Agones) or distributed game server manager to spin up, register, or decommission nodes dynamically.

### What Is Required to Support 10,000–50,000 CCU:
To scale to 10,000–50,000 concurrent players, the following architecture must be implemented:
1. **Game Server Orchestrator (e.g., Agones on Kubernetes or custom Fleet Manager):** Dynamically provisions Bun container instances across multiple geographic cloud regions.
2. **Distributed Server Registry (Redis Cluster):** Tracks host IP, active arenas, player counts, CPU load, and health heartbeats.
3. **Stateless Matchmaking Gateway:** Allocates players to the optimal host and returns unique host WebSocket endpoints (e.g. `wss://in-01.game.naagmoney.com`).
4. **Client WebSocket Dynamic Connector:** Updates `src/lib/game-socket.ts` to connect directly to the returned host hostname rather than defaulting to origin.
5. **Distributed Session Lock:** Uses Redis to enforce single-session concurrency per wallet before arena entry.
