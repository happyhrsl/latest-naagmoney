# NaagMoney Production Launch Checklist

This checklist separates repository gates from infrastructure and empirical validation. A green repository gate does not prove global capacity or low latency.

## A. Repository gates — assistant-owned

- [x] Authoritative game-server simulation and server-side validation are in the repository.
- [x] Redis-backed distributed server registry is fail-closed in production.
- [x] Arena ownership uses an exact-owner Redis lease.
- [x] Player session locking and reconnect handling exist.
- [x] Health, readiness and authenticated drain endpoints exist.
- [x] Game-server graceful termination calls drain before shutdown.
- [x] Game-server slots use unique `SERVER_ID`, `PUBLIC_HOST` and `PUBLIC_WS_URL`.
- [x] Kubernetes game-server anti-affinity and gateway topology spreading are defined.
- [x] Gateway HPA, PDBs and Redis network policy are defined.
- [x] Prometheus ServiceMonitor and availability alerts are defined.
- [x] Production database migration Job uses `prisma migrate deploy`.
- [x] Application startup is prevented from mutating the production schema.
- [x] Mutable Kubernetes image tags are rejected.
- [x] Production manifest and release preflight validators exist.
- [x] Release preflight verifies fleet inventory/generator and rollback tooling.
- [x] Regional game-server slot template exists.
- [x] Declarative fleet slot inventory and deterministic slot generator exist.
- [x] Production immutable-release rollback runbook exists.
- [ ] Reviewed Prisma migration history must be committed before the repository release gate can pass.

## B. Operator/infrastructure gates — user/infrastructure-owned

- [ ] Provision production PostgreSQL.
- [ ] Provision managed/HA Redis with TLS, authentication, persistence and failover.
- [ ] Create Kubernetes `fleet-secrets` with production values; do not commit secrets.
- [ ] Install Kubernetes Metrics Server (or equivalent metrics API).
- [ ] Install Prometheus Operator and configure durable monitoring/alert delivery.
- [ ] Configure container image registry and immutable release tags.
- [ ] Configure DNS for every public game-server WSS hostname.
- [ ] Configure cert-manager and valid production TLS issuance.
- [ ] Provision the required regional Kubernetes/node capacity.
- [ ] Generate the reviewed Prisma baseline against disposable PostgreSQL, test it, and commit it.
- [ ] Apply the reviewed migration to the production database before application rollout.

## C. Empirical performance gates — must be measured on production-like infrastructure

Record actual P50/P95/P99 values for:

- [ ] Client-to-region network RTT.
- [ ] WebSocket connect time.
- [ ] Server tick duration.
- [ ] Event-loop lag.
- [ ] Snapshot encode duration.
- [ ] Redis command latency.
- [ ] PostgreSQL query latency.
- [ ] Packet loss/reconnect rate.
- [ ] CPU, memory and network saturation.
- [ ] Arena population and shard creation behavior.

Run progressive load tests:

1. 100 CCU
2. 500 CCU
3. 1,000 CCU
4. 5,000 CCU
5. 10,000 CCU
6. Higher only after the previous level passes its SLOs.

Do not publish a capacity number until it has passed a sustained multi-host test with acceptable P95/P99 latency and no uncontrolled shard/server overload.

## D. Failure/recovery gates

- [ ] Kill one game-server host while players are connected.
- [ ] Drain one game-server slot during active traffic.
- [ ] Simulate Redis interruption and confirm production fail-closed behavior.
- [ ] Simulate gateway replica failure.
- [ ] Simulate PostgreSQL connection degradation.
- [ ] Verify reconnect/session recovery.
- [ ] Verify no duplicate arena ownership.
- [ ] Verify no duplicate player sessions.
- [ ] Verify no lost authoritative state beyond the documented recovery boundary.
- [ ] Verify rollback to the previous immutable release image.

## E. Regional rollout

Start with one region and validate it before expanding:

- [ ] Asia
- [ ] Europe
- [ ] Americas

Each additional game-server slot must have a unique server ID and WSS hostname and must pass the repository manifest validator.

## Final launch rule

**Launch only when A, B, C and D are green.**

A green repository alone means the software is prepared for production deployment; it does not mean global scale, low latency, or zero lag has been empirically proven.
