# ==============================================================================
# NaagMoney Game Server (Venom Arena) — Production Dockerfile
# High-Performance 20Hz Authoritative Multiplayer Simulation Engine
# ==============================================================================

FROM oven/bun:1-alpine AS base
WORKDIR /app

# Install build dependencies if needed
RUN apk add --no-cache curl wget libc6-compat

# Install production dependencies
COPY package.json bun.lock* ./
RUN bun install --production

# Copy source tree and configuration
COPY prisma ./prisma
COPY src ./src
COPY tsconfig.json ./

# Security: Run as non-root user
USER bun

# Default runtime configuration (overridden by orchestrator/env)
ENV NODE_ENV=production
ENV GAME_SERVER_PORT=3001
ENV PORT=3001
ENV REGION=DEFAULT

EXPOSE 3001

# Liveness probe against /health
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:${PORT}/health || exit 1

# Support graceful drain & connection teardown
STOPSIGNAL SIGTERM

ENTRYPOINT ["bun", "src/game-server/index.ts"]
