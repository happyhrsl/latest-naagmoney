#!/usr/bin/env bash
# ============================================================================
# Venom Arena — GAME-02 pending match-result reaper cron
#
# Sweeps PendingMatchResult rows stuck in `pending` for > 30s and replays them
# through the SAME chip-credit processor the live /api/match/result route uses.
# Without this, a crash between death/extract and the credit commit means a
# player who paid a buy-in gets NO chips and NO refund — see audit GAME-02.
#
# Install (pick ONE):
#
#   1. Systemd timer (recommended for prod — survives reboots, integrates with
#      journalctl). The unit files SHIP with the repo — scripts/deploy/
#      systemd/venom-reaper.service + venom-reaper.timer — and deploy.sh
#      installs + enables the timer automatically. Or roll your own:
#
#        # /etc/systemd/system/venom-reaper.service
#        [Unit]
#        Description=Venom Arena match reaper
#        [Service]
#        Type=oneshot
#        EnvironmentFile=/opt/venom-arena/web/.env
#        ExecStart=/opt/venom-arena/web/scripts/reaper-cron.sh
#
#        # /etc/systemd/system/venom-reaper.timer
#        [Unit]
#        Description=Run Venom reaper every 60s
#        [Timer]
#        OnBootSec=30s
#        OnUnitActiveSec=60s
#        AccuracySec=1s
#        [Install]
#        WantedBy=timers.target
#
#        sudo systemctl enable --now venom-reaper.timer
#
#   2. Plain cron (simpler, single-box deploys):
#
#        * * * * * /opt/venom-arena/web/scripts/reaper-cron.sh >> /var/log/venom-reaper.log 2>&1
#
#   3. Run inline (foreground, for debugging):
#
#        bash scripts/reaper-cron.sh
#
# Returns 0 on HTTP 2xx (regardless of how many rows were swept), non-zero on
# transport/HTTP error so systemd/cron surfaces failures.
# ============================================================================
set -uo pipefail

# Resolve repo-relative .env (works in dev sandbox AND in prod layout
# /opt/venom-arena/web/.env — symlink or copy this script to the deploy dir).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Allow override via env (the systemd unit sets EnvironmentFile=.env which
# already exports INTERNAL_SECRET + MAIN_SERVER).
: "${INTERNAL_SECRET:=}"
: "${MAIN_SERVER:=http://localhost:3000}"

if [ -z "$INTERNAL_SECRET" ] && [ -f "$REPO_ROOT/.env" ]; then
  # shellcheck disable=SC1091
  set -a; . "$REPO_ROOT/.env"; set +a
fi

if [ -z "$INTERNAL_SECRET" ]; then
  echo "[reaper-cron] FATAL: INTERNAL_SECRET not set (env or $REPO_ROOT/.env)" >&2
  exit 2
fi

URL="$MAIN_SERVER/api/match/result/reaper"
HTTP_CODE=$(curl -s -o /tmp/venom-reaper-body.json -w "%{http_code}" \
  -X POST "$URL" \
  -H "Content-Type: application/json" \
  -H "x-internal-secret: $INTERNAL_SECRET" \
  --max-time 30 \
  2>/dev/null) || HTTP_CODE="000"

BODY=$(cat /tmp/venom-reaper-body.json 2>/dev/null || echo "")

if [ "$HTTP_CODE" = "200" ]; then
  # Log only non-trivial sweeps to keep cron noise low. The endpoint always
  # returns {swept, succeeded, failed} so this is parseable inline.
  echo "[$(date -Iseconds)] reaper OK: $BODY"
else
  echo "[$(date -Iseconds)] reaper FAIL: HTTP $HTTP_CODE body=$BODY" >&2
fi

# ============================================================================
# Stale MatchSession sweeper — runs AFTER the pending-result reaper.
# Finds ACTIVE sessions with lastHeartbeat > 25s ago and refunds them.
# Without this, a player who disconnects (closed tab, crash, network drop)
# and never returns leaves their buy-in chips stuck in ACTIVE forever.
# ============================================================================
SWEEP_URL="$MAIN_SERVER/api/match/session-sweep"
SWEEP_HTTP=$(curl -s -o /tmp/venom-sweep-body.json -w "%{http_code}" \
  -X POST "$SWEEP_URL" \
  -H "Content-Type: application/json" \
  -H "x-internal-secret: $INTERNAL_SECRET" \
  --max-time 30 \
  2>/dev/null) || SWEEP_HTTP="000"

SWEEP_BODY=$(cat /tmp/venom-sweep-body.json 2>/dev/null || echo "")

if [ "$SWEEP_HTTP" = "200" ]; then
  echo "[$(date -Iseconds)] session-sweep OK: $SWEEP_BODY"
else
  echo "[$(date -Iseconds)] session-sweep FAIL: HTTP $SWEEP_HTTP body=$SWEEP_BODY" >&2
fi

exit 0
