#!/bin/bash
# ============================================================================
# Venom Arena — Docker Entrypoint
# ============================================================================
# Runs for the WEB container only (game-server overrides entrypoint to []).
#
# Production schema changes are deployment-owned: this container verifies that
# reviewed Prisma migrations are present/applied, but never mutates the schema.
# ============================================================================

set -e

echo "============================================"
echo "  Venom Arena — Web Server Starting"
echo "============================================"
echo ""

# ── 1. Verify PostgreSQL + deployed migration state ────────────────────────
if [ -n "$DATABASE_URL" ]; then
  echo "[1/4] Verifying PostgreSQL and deployed migration state..."
  if ! bunx prisma migrate status 2>&1; then
    echo "❌ Database migrations are missing, pending, or incompatible. Refusing to start."
    echo "   Apply the reviewed release migration before restarting the web fleet."
    exit 1
  fi
  echo "✅ PostgreSQL reachable and migration state is clean."
fi

# ── 2. Schema changes are deployment-owned, never startup-owned ─────────────
echo "[2/4] Database schema mutation disabled in application startup."

# ── 3. Generate Prisma client ───────────────────────────────────────────────
echo "[3/4] Generating Prisma client..."
if ! bunx prisma generate 2>&1; then
  echo "❌ Prisma client generation failed. Refusing to start."
  exit 1
fi
echo "✅ Prisma client ready."

# ── 4. Create admin account (idempotent) ────────────────────────────────────
echo "[4/4] Ensuring admin account exists..."
if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_PASSWORD" ]; then
  if ! bun scripts/create-admin.ts 2>&1; then
    echo "❌ Admin provisioning failed. Refusing to start."
    exit 1
  fi
else
  echo "  No admin credentials configured; skipping admin provisioning."
fi
echo "✅ Admin initialization complete."

echo ""
echo "============================================"
echo "  Starting Next.js server..."
echo "============================================"

exec "$@"
