<div align="center">

# 🎯 MatchMaker

### Real-Time Matchmaking System with Event-Driven Architecture

*A production-style demo showcasing Kafka + Redis for real-time matchmaking with proper idempotency, graceful shutdown, and scalable microservices architecture.*

[![TypeScript](https://img.shields.io/badge/TypeScript-5.5-blue?logo=typescript)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20-green?logo=node.js)](https://nodejs.org/)
[![Kafka](https://img.shields.io/badge/Kafka-7.5-black?logo=apache-kafka)](https://kafka.apache.org/)
[![Redis](https://img.shields.io/badge/Redis-7-red?logo=redis)](https://redis.io/)
[![Docker](https://img.shields.io/badge/Docker-Compose-blue?logo=docker)](https://www.docker.com/)

</div>

---

## 🎯 Project Overview

**MatchMaker** is a **real-time matchmaking system** that demonstrates production-grade event-driven architecture patterns. Built for engineers who want to see how Kafka, Redis, and microservices work together in practice.

When two users swipe right on each other, they instantly match. The system uses **Kafka for event streaming**, **Redis for state management**, and implements proper **idempotency**, **graceful shutdown**, and **health checks** — the kind of patterns you'd see in real production systems.

```
User A swipes right → API → Kafka → Worker → Redis → Match created! 🎉
```

---

## ✨ What This Project Demonstrates

- ✅ **Event-Driven Architecture** with Kafka for async processing
- ✅ **Microservices** with API and Worker services
- ✅ **Idempotency** using Redis for duplicate event prevention
- ✅ **Graceful Shutdown** for zero-downtime deployments
- ✅ **Health Checks** that actually check dependencies
- ✅ **Structured Logging** with proper metadata
- ✅ **Docker Compose** orchestration for local development
- ✅ **TypeScript** with Zod validation and clean patterns

---

## 🚀 Quick Start

```bash
# Clone and run
git clone https://github.com/kritinkaul/matchmaker.git
cd matchmaker

# Start everything with the smoke test
./scripts/smoke-test.sh
```

That's it! The smoke test will:
1. Start all services (Kafka, Redis, API, Worker)
2. Send test swipes to create a match
3. Verify the match was created correctly

---

## 🏗️ Architecture

```
┌──────────────┐        ┌──────────────┐        ┌──────────────┐
│              │        │              │        │              │
│    Client    │───────▶│     API      │───────▶│    Kafka     │
│              │ HTTP   │   (Express)  │ publish│   (swipes)   │
│              │        │              │        │              │
└──────────────┘        └──────┬───────┘        └──────┬───────┘
                               │                       │
                               │ read                  │ consume
                               ▼                       ▼
                        ┌──────────────┐        ┌──────────────┐
                        │              │        │              │
                        │    Redis     │◀───────│    Worker    │
                        │  (state)     │ write  │  (matching)  │
                        │              │        │              │
                        └──────────────┘        └──────────────┘
```

### 💡 Design Decisions

| Component | Why? |
|-----------|------|
| **Kafka** | Durable, ordered event delivery. Keyed by `userId` for per-user ordering. |
| **Redis** | Lightning-fast state storage with SET operations for O(1) lookups. |
| **Separate Services** | API stays responsive. Workers scale independently based on load. |
| **Idempotency Keys** | Handles Kafka redelivery gracefully. Events processed exactly once. |

---

## 📊 Data Model

### Redis Keys

```
likes:{userId}      → SET of users they've swiped right on
matches:{userId}    → SET of mutual matches  
processed:{eventId} → Idempotency marker (24h TTL)
```

### Kafka Events

```
Topic: swipes
Key: userId (ensures ordering per user)
Value: SwipeEvent {
  eventId: uuid
  ts: ISO timestamp
  userId: string
  targetUserId: string
  direction: "left" | "right"
}
```

---

## 🔌 API Reference

### POST `/swipe`

Queue a swipe for async processing.

```bash
curl -X POST http://localhost:3000/swipe \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "alice",
    "targetUserId": "bob",
    "direction": "right"
  }'
```

**Response:**
```json
{
  "status": "queued",
  "eventId": "550e8400-e29b-41d4-a716-446655440000"
}
```

### GET `/users/:id/matches`

Get a user's matches.

```bash
curl http://localhost:3000/users/alice/matches
```

**Response:**
```json
{
  "userId": "alice",
  "matches": ["bob", "charlie"]
}
```

### GET `/health`

Health check with dependency status. Returns `503` if any dependency is down (useful for k8s readiness probes).

```json
{
  "status": "ok",
  "service": "matchmaker-api",
  "timestamp": "2024-01-15T10:30:00.000Z",
  "dependencies": {
    "kafka": "connected",
    "redis": "connected"
  }
}
```

---

## 🧠 Matching Algorithm

```
On RIGHT swipe from A → B:
  1. Check if event already processed (idempotency)
  2. Add B to likes:A
  3. Check if A is in likes:B (mutual check)
  4. If mutual → create match (add to both matches sets)
  5. Mark event as processed

On LEFT swipe:
  1. Check idempotency
  2. Mark processed (no state changes needed)
```

---

## 📁 Project Structure

```
matchmaker/
├── docker-compose.yml          # Orchestration (Kafka, Redis, services)
├── services/
│   ├── api/                    # REST API + Kafka Producer
│   │   ├── Dockerfile          # Multi-stage build
│   │   └── src/
│   │       ├── index.ts        # Entry point, graceful shutdown
│   │       ├── routes.ts       # Express endpoints
│   │       ├── kafka.ts        # Producer with connection tracking
│   │       ├── redis.ts        # Read operations
│   │       ├── config.ts       # Environment config
│   │       └── logger.ts       # Structured logging
│   └── worker/                 # Kafka Consumer + Matching Logic
│       ├── Dockerfile          # Multi-stage build
│       └── src/
│           ├── index.ts        # Entry point, shutdown
│           ├── consumer.ts     # Kafka consumer
│           ├── matcher.ts      # Matching business logic
│           ├── redis.ts        # Write operations
│           ├── config.ts       # Environment config
│           └── logger.ts       # Structured logging
├── shared/
│   └── types.ts                # Zod schemas, types, Redis key helpers
└── scripts/
    └── smoke-test.sh           # End-to-end integration test
```

---

## 🛠️ Development

### View Logs

```bash
# All services
docker compose logs -f

# Specific service
docker compose logs -f api
docker compose logs -f worker
```

### Inspect Redis State

```bash
docker compose exec redis redis-cli

# Check who alice liked
SMEMBERS likes:alice

# Check alice's matches
SMEMBERS matches:alice

# Check processed events
KEYS processed:*
```

### Inspect Kafka Messages

```bash
docker compose exec kafka kafka-console-consumer \
  --bootstrap-server localhost:9092 \
  --topic swipes \
  --from-beginning
```

### Clean Slate

```bash
# Stop and remove everything (including volumes)
docker compose down -v
```

---

## 🎓 What You'll Learn

This project demonstrates patterns used in real production systems:

- **Event Sourcing** — All state changes flow through events
- **Idempotency** — Safe to replay events without side effects
- **Graceful Degradation** — Health checks report partial failures
- **Observability** — Structured logs with context
- **Container Orchestration** — Docker Compose for local dev
- **TypeScript Best Practices** — Strict types, Zod validation, clean code

---

## 🚀 Production Considerations

This is a demo optimized for learning. For production, you'd add:

- **Scalability**
  - [ ] Multiple Kafka partitions
  - [ ] Worker replicas with consumer group balancing
  - [ ] Redis cluster for high availability

- **Reliability**
  - [ ] Dead letter queue for poison messages
  - [ ] Circuit breakers for external dependencies
  - [ ] Distributed tracing (OpenTelemetry)

- **Security**
  - [ ] API authentication (JWT, OAuth)
  - [ ] Rate limiting per user
  - [ ] TLS for all connections

- **Monitoring**
  - [ ] Prometheus metrics
  - [ ] Grafana dashboards
  - [ ] Alert manager

- **Features**
  - [ ] User service with profiles
  - [ ] Push notifications on match
  - [ ] WebSocket for real-time updates

---

## 📝 License

MIT © [Kritin Kaul](https://github.com/kritinkaul)

---

<div align="center">

**Built with ❤️ by [Kritin Kaul](https://github.com/kritinkaul)**

If you found this helpful, give it a ⭐️!

</div>
