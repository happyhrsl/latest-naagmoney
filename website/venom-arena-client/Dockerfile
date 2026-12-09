# ============================================================================
# Venom Arena — Dockerfile (multi-stage build)
# ============================================================================
# Produces a single image that runs BOTH:
#   - Web server:   bun .next/standalone/server.js  (port 3000)
#   - Game server:  bun mini-services/game-server/index.ts  (port 3001)
#
# The game server imports shared code from src/lib/snake/ and src/lib/game-config,
# so both services share the same image with different entrypoints.
# ============================================================================

# ── Stage 1: Dependencies ───────────────────────────────────────────────────
FROM oven/bun:1.1 AS deps

WORKDIR /app

# Copy lockfile + package.json first (cache layer)
COPY package.json bun.lock ./
COPY mini-services/game-server/package.json ./mini-services/game-server/

# Install all dependencies (including devDeps for the build step)
RUN bun install --frozen-lockfile

# ── Stage 2: Build ──────────────────────────────────────────────────────────
FROM deps AS builder

WORKDIR /app

# Copy prisma schema + generate client
COPY prisma ./prisma
RUN bunx prisma generate

# Copy all source code
COPY . .

# Build Next.js (standalone output — creates .next/standalone/server.js)
ENV NEXT_TELEMETRY_DISABLED=1
RUN bun run build

# ── Stage 3: Production ────────────────────────────────────────────────────
FROM oven/bun:1.1-slim AS production

WORKDIR /app

# Install OpenSSL (needed by Prisma client) + curl (healthcheck)
RUN apt-get update && apt-get install -y --no-install-recommends \
    openssl curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Copy the standalone Next.js build
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

# Copy the game server + shared lib code
COPY --from=builder /app/mini-services ./mini-services
COPY --from=builder /app/src/lib ./src/lib

# Copy Prisma migration history + scripts. Production migrations are applied by the deployment job.
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/package.json ./package.json

# Copy the entrypoint script
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

# Prisma client (already generated in builder, but copy the binary)
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma

# Expose both ports
EXPOSE 3000 3001

# Health check (web server)
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD curl -f http://localhost:3000/api/live || exit 1

# The entrypoint verifies deployed migrations, creates admin, then starts
# Next.js. Schema mutation is intentionally not performed at application startup.
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["bun", "server.js"]
