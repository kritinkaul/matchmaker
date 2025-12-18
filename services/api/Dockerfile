#
# Multi-stage Dockerfile for the API service
#
# Stage 1: Build the TypeScript
# Stage 2: Run the compiled JavaScript
#

# ─────────────────────────────────────────────────────────────────────────────
# Stage 1: Builder
# ─────────────────────────────────────────────────────────────────────────────

FROM node:20-alpine AS builder

WORKDIR /app

# Copy shared package first (for layer caching)
COPY shared/ ./shared/
RUN cd shared && npm install

# Copy API package.json and install deps
COPY services/api/package*.json ./services/api/
RUN cd services/api && npm install

# Copy API source and build
COPY services/api/ ./services/api/
RUN cd services/api && npm run build

# ─────────────────────────────────────────────────────────────────────────────
# Stage 2: Runtime
# ─────────────────────────────────────────────────────────────────────────────

FROM node:20-alpine AS runtime

# Don't run as root
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

WORKDIR /app

# Copy built artifacts and production deps
COPY --from=builder /app/shared ./shared
COPY --from=builder /app/services/api/dist ./services/api/dist
COPY --from=builder /app/services/api/node_modules ./services/api/node_modules
COPY --from=builder /app/services/api/package.json ./services/api/

USER nodejs

WORKDIR /app/services/api

EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "dist/index.js"]
