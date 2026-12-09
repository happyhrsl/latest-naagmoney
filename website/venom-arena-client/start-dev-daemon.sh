#!/bin/bash
# Daemon launcher — fully detaches the dev server from the calling shell.
# Paths are derived from THIS script's location — works on any machine/checkout.
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

set -a; source .env; source .env.local; set +a
export NODE_OPTIONS="--max-old-space-size=4096"
export PATH="$PWD/node_modules/.bin:$PATH"

# setsid + background + full redirection = survives parent shell exit
setsid bun run dev >> dev.log 2>&1 < /dev/null &
echo $! > dev-daemon.pid
echo "Dev server daemon launched (PID $!)"
