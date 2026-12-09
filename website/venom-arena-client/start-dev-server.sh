#!/bin/bash
# Start the Next.js dev server fully detached (survives parent shell exit).
# Uses setsid so the process is reparented to init (PID 1) — same pattern as
# start-game-server.sh — so it persists across Bash tool invocations.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG="/home/z/my-project/dev.log"

# Stale shell DATABASE_URL (e.g. an exported file: URL) overrides .env for
# Next.js — drop it so the repo .env (PostgreSQL) wins.
unset DATABASE_URL

# PostgreSQL must be up before Next.js — bring up the embedded dev cluster
# if :5432 isn't listening (idempotent, no-op when already running).
"$ROOT/start-dev-postgres.sh" || true

# Don't start if port 3000 is already listening
if ss -tlnp 2>/dev/null | grep -q ':3000 '; then
  echo "[start-dev-server] Port 3000 already in use, skipping."
  exit 0
fi

cd "$ROOT"
setsid env NODE_OPTIONS=--max-old-space-size=8192 bun run dev > "$LOG" 2>&1 < /dev/null &
echo "[start-dev-server] Spawned dev server (8GB heap) — PID group $!"
exit 0
