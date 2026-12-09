# NaagMoney — Global Launch Readiness Gates

Authoritative source of truth: current main code plus measured test evidence. Architectural extrapolation is never treated as empirical proof.

## P0 — Real-time latency
- [ ] Arena tick P95 <= 35ms
- [ ] Arena tick P99 <= 45ms
- [ ] Node-wide tick/event-loop P95 <= 50ms
- [ ] Gameplay snapshot-gap P95 <= 100ms
- [x] No synchronous snapshot fallback on the authoritative loop
- [x] WebSocket backpressure bounded and observable
- [ ] Input latency remains stable under snapshot pressure

## P0 — Scaling
- [x] Hard arena/entity cap (200 live entities per arena)
- [ ] Real players distributed across sibling shards before latency degradation
- [x] Per-process active-arena budget based on CPU
- [x] Fleet allocator uses CPU, active arenas, and players; tick-P95-aware admission remains a measured launch gate
- [x] Redis-backed single-owner arena locking in production (fail-closed when Redis is unavailable)
- [x] Region-aware RTT-aware routing (server health RTT probe + load score)
- [ ] Drain/failure recovery verified across hosts

## P0 — Food/state correctness
- [x] Food does not disappear between 5Hz viewport updates
- [ ] Food eat/respawn/hash synchronization regression tests
- [ ] Reconnect preserves correct authoritative state
- [x] Empty arena hibernation prevents ghost-arena memory growth

## P0 — Economy/failure safety
- [x] Server/host/arena failure refunds are server-authoritative
- [x] Refunds are durable and idempotent
- [x] Normal settlement cannot be refunded
- [ ] Real multi-host chaos refund test
- [x] Atomic buy-in + match-session creation verified

## P1 — Production infrastructure
- [ ] External production Redis
- [ ] Managed PostgreSQL, backups and connection pooling
- [ ] TLS/WSS
- [ ] Health/readiness/drain integrated with orchestration
- [ ] Autoscaling based on gameplay telemetry
- [ ] Prometheus/Sentry/logging and alerts
- [ ] CI typecheck/tests/build/launch checks (Prisma generation fixed; current run still needs to pass)

## P1 — Player experience
- [ ] Regional RTT measurement
- [ ] Server simulation latency separated from network RTT
- [x] Client snapshot age/gap telemetry
- [ ] Reconnect duration/rate telemetry
- [ ] Android/iOS/mobile-web/desktop validation
- [ ] Low-end mobile performance validation

## P1 — Scale proof
- [x] 100 real WebSockets proven
- [x] 250 real WebSockets proven
- [ ] 500+ CCU must meet latency gates before being called safe
- [ ] 1,000 CCU multi-host test
- [ ] 10K cloud distributed real-WebSocket test
- [ ] 50K cloud distributed real-WebSocket test
- [ ] 100K cloud distributed real-WebSocket test
- [ ] Never label extrapolation as proven capacity

## Current blockers from the Oct 6 evidence
1. Previous benchmark evidence showed node-wide multi-arena contention at roughly 120–164ms P95 at higher density; this must be re-measured after the current CPU/arena admission changes.
2. Previous snapshot P95 gaps remained far above the real-time target at 250+ CCU; this must be re-measured after strict non-blocking snapshots and worker replacement.
3. 1K/2K/10K/50K/100K capacity is not empirically proven.
4. Production multi-host Redis/PostgreSQL/cloud deployment still needs staging validation.
5. Regional RTT and client-observed snapshot age are instrumented but still need measured regional evidence.
6. Automated CI must pass before merge.
7. Food eat/respawn/hash and reconnect regression tests remain to be completed.

## Launch rule
Do not declare global launch-ready until every P0 gate is green and required cloud load/chaos tests produce measured evidence.
