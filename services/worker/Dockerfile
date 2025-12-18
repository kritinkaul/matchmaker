#
# Multi-stage Dockerfile for the Worker service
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

# Copy worker package.json and install deps
COPY services/worker/package*.json ./services/worker/
RUN cd services/worker && npm install

# Copy worker source and build
COPY services/worker/ ./services/worker/
RUN cd services/worker && npm run build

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
COPY --from=builder /app/services/worker/dist ./services/worker/dist
COPY --from=builder /app/services/worker/node_modules ./services/worker/node_modules
COPY --from=builder /app/services/worker/package.json ./services/worker/

USER nodejs

WORKDIR /app/services/worker

CMD ["node", "dist/index.js"]
