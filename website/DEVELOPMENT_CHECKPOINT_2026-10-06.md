# NaagMoney Development Checkpoint — 2026-10-06

## Purpose

This file is a visible repository checkpoint for the completed engineering work currently present on the `perf/strict-nonblocking-snapshots` branch.

## Verified remote state

- Repository: `happyhrsl/NMVA`
- Primary branch: `main`
- Historical feature branch: `perf/strict-nonblocking-snapshots`
- Pull Request: #3 — MERGED
- Merge commit: `5a9e1de826648ad3575379137e79399baad1fe8b`
- Merged feature-branch head: `6bfe649b8fb9e3cbf60eeeeec82d1fbcc7586b54`
- PR commit count at merge: 104

## Completed engineering areas

### Authoritative simulation and snapshot pipeline

- Strictly non-blocking 20 Hz snapshot dispatch.
- Latest-snapshot-wins worker behavior.
- No synchronous snapshot-encoding fallback.
- Worker timeout/error/exit handling drops stale render snapshots.
- Worker generation guards prevent late results from replaced workers.
- Shutdown prevents unwanted worker respawn.
- Snapshot timestamp and gap telemetry.
- WebSocket backpressure protection and render-drop counters.
- String-table delta ordering fixed so failed sends do not advance client state.

### Food streaming

- Fixed the food viewport disappearing/blinking bug.
- Food is retained between the lower-frequency viewport updates.
- Explicit food-update protocol flag is used so intermediate snapshots do not clear the client's food state.

### Arena capacity and competitive configuration

- Online competitive arena player cap reduced to the validated 200-player target.
- Active simulation arena budget is CPU-aware.
- Arena ownership is claimed before simulation.
- Overloaded arenas reject admission when no healthy sibling/capacity is available.
- Online competitive tiers use 200 bots.
- Practice/offline tiers intentionally retain 500 bots.
- Automated tests verify the competitive/practice bot configuration.

### Distributed fleet and regional routing

- Redis-backed server registry with heartbeat/TTL.
- Region-aware fleet allocation.
- Arena ownership leases.
- Distributed player session locks.
- Stale-session recovery for unhealthy hosts.
- Dynamic WebSocket routing to the assigned host.
- Drain/readiness/health endpoints.
- Prometheus metrics.
- Production fail-closed behavior when distributed capacity infrastructure is unavailable.
- Fleet admission filters for unhealthy/draining/overloaded servers.

### Match integrity and economy safety

- Durable match sessions.
- Transaction ledger.
- Atomic/idempotent buy-in handling.
- PostgreSQL serialization for concurrent joins by the same player.
- Crash/host-failure/admin-abort refund path.
- Normal death/extraction settlement remains non-refundable.
- Conditional state transitions prevent duplicate refunds.
- Recovery endpoint protection.
- Distributed lock acquisition/release safety.

### Deployment and CI

- Docker production configuration.
- Fleet docker-compose configuration.
- Kubernetes deployment manifests.
- CI typecheck/build/test gates.
- Embedded PostgreSQL setup for unit tests.
- Client build no longer requires Redis during static module evaluation.
- Latest verified CI at the checkpoint is green.

## Empirical scale validation status

The repository's global-scale reports explicitly distinguish measured capacity from architectural targets.

Measured results on the reference 4-core/8-thread host showed that stable low-latency capacity depends strongly on arena/entity concentration. A single concentrated arena is substantially more expensive than distributing players across arenas/nodes.

The following are **not claimed as empirically proven** by this checkpoint:

- 1,500 CCU per node
- 2,000 CCU per node
- 10,000 CCU
- 50,000 CCU
- 100,000 CCU

Those remain scale targets requiring appropriately provisioned multi-node infrastructure and further production-like load validation.

## Important remaining work

External production provisioning is still required before public launch, including real Redis/PostgreSQL infrastructure, multi-host/region deployment, domain/TLS, secrets, store credentials, monitoring/alerting, and final production load validation.

This checkpoint was merged into `main` through PR #3. The repository should now be treated as the primary development branch, with subsequent completed work committed directly to `main`.
