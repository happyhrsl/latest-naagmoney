#!/bin/bash
# Start the user-space dev PostgreSQL fully detached (survives parent shell exit).
# Same setsid pattern as start-dev-server.sh / start-game-server.sh.
# Data dir: /home/z/my-project/db/postgres-data (gitignored).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG="/tmp/dev-postgres.log"

# Don't start if 5432 is already listening
if ss -tlnp 2>/dev/null | grep -q ':5432 '; then
  echo "[start-dev-postgres] Port 5432 already in use, skipping."
  exit 0
fi

cd "$ROOT"
setsid bun scripts/dev-postgres.ts > "$LOG" 2>&1 < /dev/null &
echo "[start-dev-postgres] Spawned dev postgres — PID group $!"
exit 0
