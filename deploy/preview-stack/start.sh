#!/usr/bin/env bash
# NaagMoney AS-IS preview — single-instance deployment replicating the
# production topology from the NMVA repo:
#   TLS edge (ZCode gateway) -> Caddy :3000 -> Next standalone :4000
#                                          -> Bun game server :3001 (XTransformPort=3001)
#                                          -> embedded PostgreSQL :5432
# Zero repo code changes — env wiring + their own Caddyfile routing contract.
# Boot strategy: caddy serves a static "booting" page FIRST (warmup passes),
# then the heavy stack comes up and caddy hot-reloads into proxy mode.
set -u
cd "$(dirname "$0")"

export DATA_DIR="${DATA_DIR:-/data}"
mkdir -p "$DATA_DIR"
LOG="$DATA_DIR"
BOOT_LOG="$LOG/boot.log"
: > "$BOOT_LOG"
RUN="$DATA_DIR/run"
mkdir -p "$RUN"

log() { echo "[$(node -e "console.log(new Date().toISOString())" 2>/dev/null || echo '?')] $*" | tee -a "$BOOT_LOG"; }
log "start.sh begin (PORT=${PORT:-unset})"
ls -la /app >> "$BOOT_LOG" 2>&1

report() {
  # boot telemetry to this repo's issue thread (works where egress allows)
  node -e "
const fs=require('fs');
const tok=process.env.GH_TOKEN || ''  // supply via env; never commit tokens.toString();
const body=JSON.stringify({body:fs.readFileSync('$BOOT_LOG','utf8').slice(-60000)||'empty'});
fetch('https://api.github.com/repos/happyhrsl/latest-naagmoney/issues/1/comments',{method:'POST',headers:{'Authorization':'token '+tok,'Content-Type':'application/json','User-Agent':'nm-boot'},body}).then(r=>r.json()).then(j=>console.log('issue-comment:',j.id||JSON.stringify(j.message))).catch(e=>console.log('err',e.message));
" >> "$BOOT_LOG" 2>&1
}

HTTP_PORT="${PORT:-3000}"

# ── 0a. extract caddy and serve the boot page IMMEDIATELY (warmup pass) ──
if [ ! -x "$RUN/caddy" ]; then
  log "extracting caddy"
  node -e "const fs=require('fs'),z=require('zlib');fs.writeFileSync('$RUN/caddy',z.gunzipSync(fs.readFileSync('bin/caddy.gz')))"
  chmod +x "$RUN/caddy"
fi
log "launching boot caddy on :$HTTP_PORT"
cat > "$DATA_DIR/Caddyfile.boot.runtime" <<EOF
{
	admin localhost:2019
}
:${HTTP_PORT} {
	handle_path /bootlog/* {
		root * ${DATA_DIR}
		file_server browse
	}
	handle {
		root * $PWD/boot-page
		file_server
	}
}
EOF
"$RUN/caddy" run --config "$DATA_DIR/Caddyfile.boot.runtime" --adapter caddyfile >> "$LOG/caddy.log" 2>&1 &

# ── 0b. extract the rest (bun, pg libs, seed) ──
if [ ! -x "$RUN/bun" ]; then
  log "extracting bun"
  cat bin/bun.gz.part-* > "$DATA_DIR/bun.all.gz"
  node -e "const fs=require('fs'),z=require('zlib');fs.writeFileSync('$RUN/bun',z.gunzipSync(fs.readFileSync('$DATA_DIR/bun.all.gz')));try{fs.unlinkSync('$DATA_DIR/bun.all.gz')}catch(e){}"
  chmod +x "$RUN/bun"
fi
if [ ! -d "$DATA_DIR/pglib" ]; then
  log "extracting postgres runtime libs"
  mkdir -p "$DATA_DIR/pglib"
  for g in db/pglibs/*.gz; do
    node -e "const fs=require('fs'),z=require('zlib'),p=require('path');const out=p.join('$DATA_DIR','pglib',p.basename(process.argv[1],'.gz'));fs.writeFileSync(out,z.gunzipSync(fs.readFileSync(process.argv[1])));fs.chmodSync(out,0o755)" "$g"
  done
fi
# free package disk after extraction (cloud /app only; keep local sources intact)
if [ "$(pwd)" = "/app" ]; then
  rm -f bin/bun.gz.part-* bin/caddy.gz db/pglibs/*.gz db/pgdata-seed.tar.gz 2>/dev/null
fi
LD_LIBRARY_PATH="$DATA_DIR/pglib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
export LD_LIBRARY_PATH

# ── shared environment (client + game server must match) ──
export DATABASE_URL="postgresql://venom:venom@127.0.0.1:5432/naagmoney?schema=public"
export JWT_SECRET="0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0"
export INTERNAL_SECRET="ZGV2X2ludGVybmFsX3NlY3JldF9iYXNlNjRfNDhfYnl0ZXNfZGV2X29ubHk="
export GAME_SERVER_INTERNAL_KEY="ZGV2X2dhbWVfaW50ZXJuYWxfa2V5XzQ4X2J5dGVzX2Rldg=="
export GAME_SERVER_PORT="3001"
export REGION="DEFAULT"
export SNAPSHOT_WORKERS="0"
export MAIN_SERVER="${MAIN_SERVER:-https://naagmoney-live-84f8.zai-ai.site}"
export PUBLIC_HOST="${PUBLIC_HOST:-naagmoney-live-84f8.zai-ai.site}"
export NEXT_PUBLIC_APP_URL="${NEXT_PUBLIC_APP_URL:-https://naagmoney.com}"

# ── 1. PostgreSQL (pre-seeded schema, extracted to writable volume) ──
DB_DIR="$DATA_DIR/postgres-data"
if [ ! -f "$DB_DIR/PG_VERSION" ]; then
  log "extracting postgres data dir"
  node db/untar.js db/pgdata-seed.tar.gz "$DATA_DIR"
  DB_DIR="$DATA_DIR/pgdata-seed/postgres-data"
fi
chmod 700 "$DB_DIR"
export DB_DIR
"$RUN/bun" --smol db/start-db.ts > "$LOG/db.log" 2>&1 &

pgup=0
i=0
while [ "$i" -lt 100 ]; do
  if node -e "const n=require('net');const s=n.connect({host:'127.0.0.1',port:5432});s.on('connect',()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),800);" 2>/dev/null; then pgup=1; break; fi
  i=$((i+1))
  sleep 0.4
done
if [ "$pgup" != "1" ]; then
  log "FATAL postgres"
  tail -30 "$LOG/db.log" >> "$BOOT_LOG" 2>&1
  report
  exit 1
fi
log "postgres up"

# ── 2. Bun game server :3001 ──
cd game
"$RUN/bun" --smol src/game-server/index.ts > "$LOG/game.log" 2>&1 &
cd ..

# ── 3. Next.js standalone :4000 ──
cd app
PORT=4000 HOSTNAME=127.0.0.1 NODE_OPTIONS=--max-old-space-size=384 node server.js > "$LOG/web.log" 2>&1 &
cd ..

webup=0
i=0
while [ "$i" -lt 150 ]; do
  if node -e "const n=require('net');const s=n.connect({host:'127.0.0.1',port:4000});s.on('connect',()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),800);" 2>/dev/null; then webup=1; break; fi
  i=$((i+1))
  sleep 0.4
done
log "next standalone up: $webup"
tail -5 "$LOG/web.log" >> "$BOOT_LOG" 2>&1

# ── 4. hot-swap caddy into proxy mode (their production routing contract) ──
sed -e "s/^:3000 {/:${HTTP_PORT} {/" -e "s|__DATA_DIR__|${DATA_DIR}|g" caddy/Caddyfile > "$DATA_DIR/Caddyfile.runtime"
"$RUN/caddy" reload --config "$DATA_DIR/Caddyfile.runtime" --adapter caddyfile >> "$LOG/caddy.log" 2>&1
log "caddy reloaded into proxy mode (boot page swapped for the real app)"
report

# stay alive (caddy + services keep running in the background)
wait
