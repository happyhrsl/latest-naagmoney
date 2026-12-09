# NaagMoney Production Release Rollback Runbook

This runbook is for an operator with Kubernetes access. It is procedural: the repository does not execute production rollback actions automatically.

## Rollback principles

1. Stop the rollout first if the new release is still progressing.
2. Keep the previous immutable image available.
3. Do not roll back PostgreSQL schema automatically. A migration may be irreversible or require a separately reviewed forward fix.
4. Only roll the application back when the previous image is schema-compatible with the current database.
5. After rollback, verify health, readiness, Redis registration, arena ownership, reconnect behavior, and metrics before reopening traffic.

## 1. Capture the incident state

Record:

- current release tag/image digest
- previous known-good release tag/image digest
- affected region/slot
- deployment events
- /health and /ready status
- game-server tick/error metrics
- Redis/PostgreSQL error rates
- active player/reconnect symptoms

Useful commands:

~~~
kubectl -n naagmoney get deployments,pods
kubectl -n naagmoney rollout status deployment/gateway-web --timeout=60s
kubectl -n naagmoney get events --sort-by=.lastTimestamp | tail -50
~~~

## 2. Stop a bad rollout

For an actively failing deployment:

~~~
kubectl -n naagmoney rollout pause deployment/gateway-web
kubectl -n naagmoney rollout pause deployment/game-server-asia-1
kubectl -n naagmoney rollout pause deployment/game-server-asia-2
~~~

Only pause affected deployments; do not unnecessarily interrupt healthy regions.

## 3. Roll back the affected application deployment

Inspect rollout history:

~~~
kubectl -n naagmoney rollout history deployment/gateway-web
kubectl -n naagmoney rollout history deployment/game-server-asia-1
kubectl -n naagmoney rollout history deployment/game-server-asia-2
~~~

Rollback the affected deployment to its previous ReplicaSet:

~~~
kubectl -n naagmoney rollout undo deployment/gateway-web
kubectl -n naagmoney rollout undo deployment/game-server-asia-1
kubectl -n naagmoney rollout undo deployment/game-server-asia-2
~~~

Then wait for readiness:

~~~
kubectl -n naagmoney rollout status deployment/gateway-web --timeout=180s
kubectl -n naagmoney rollout status deployment/game-server-asia-1 --timeout=180s
kubectl -n naagmoney rollout status deployment/game-server-asia-2 --timeout=180s
~~~

For a slot that must be pinned to a specific immutable release, render the manifests with that exact release tag and apply the reviewed manifest instead of relying on ambiguous rollout history.

## 4. Validate the fleet after rollback

Check:

~~~
kubectl -n naagmoney get pods -o wide
kubectl -n naagmoney get endpoints
~~~

For each game-server slot, verify:

- /health returns HTTP 200.
- /ready returns HTTP 200.
- The server registers under the expected unique SERVER_ID.
- The expected WSS hostname remains associated with that server.
- No duplicate Redis arena ownership appears.
- No duplicate player session lock appears during reconnect testing.
- Draining behavior still works.

If Prometheus is installed, inspect fleet availability alerts and tick/event-loop metrics before restoring normal traffic.

## 5. Database migration safety

**Never run prisma migrate reset or prisma db push as a rollback mechanism in production.**

If the failed release introduced a database migration:

- determine whether the migration was backward-compatible with the previous application image;
- if compatible, application rollback may proceed;
- if incompatible, keep the compatible application image deployed and ship a reviewed forward migration/fix;
- restore PostgreSQL only through the organization's separately reviewed backup/PITR procedure.

## 6. Resume or restore traffic

If a rollout was paused and the deployment is confirmed healthy:

~~~
kubectl -n naagmoney rollout resume deployment/gateway-web
kubectl -n naagmoney rollout resume deployment/game-server-asia-1
kubectl -n naagmoney rollout resume deployment/game-server-asia-2
~~~

Confirm:

- gateway readiness is green;
- game-server readiness is green;
- WebSocket connections succeed;
- reconnects return players to the correct server/session boundary;
- no new error spike appears.

## 7. Closeout

Record the incident, release tag, rollback target, database migration state, affected slots, player impact, and corrective action.

Do not declare the release safe again until the failed scenario has a regression test or an explicit documented infrastructure control.

## Regional expansion

Additional game-server slots are independently addressed. Roll back only the affected slot where possible. Use fleet-slots.json and the deterministic generator to reproduce the exact slot manifest rather than manually editing generated YAML.

See PRODUCTION-LAUNCH-CHECKLIST.md for the complete production gate list.
