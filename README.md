# MatchMaker

A small, production-style **real-time matchmaking** service built around **Kafka**, **Redis**, and **Node.js/TypeScript**.

It’s intentionally opinionated and minimal: one API, one worker, one Kafka topic, clear data model.

```
User A swipes right
        │
        ▼
      Kafka  ─────────▶  Worker  ─────────▶  Redis
   (swipes topic)      (matching)          (likes + matches)
```

---

## Quick Start

```bash
# Start everything and run the smoke test
./scripts/smoke-test.sh

# Or manually:
docker compose up -d --build
curl http://localhost:3000/health
```

---

## What this project shows

- **Event-driven design**: HTTP API writes immutable `SwipeEvent`s to Kafka; worker reacts.
- **Per-user ordering**: Kafka messages keyed by `userId` to keep a user’s swipes in order.
- **Idempotent consumers**: Redis `processed:{eventId}` keys to safely handle Kafka redelivery.
- **Simple but real matching logic**: mutual right swipes become matches.
- **Production-ish details**: multi-stage Docker, health checks, graceful shutdown, smoke test.

---

## Architecture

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

### Why this architecture?

| Decision | Rationale |
|----------|-----------|
| **Kafka for events** | Durable, ordered delivery. Key by `userId` ensures per-user ordering. |
| **Redis for state** | Fast reads/writes. SETs for O(1) membership checks. |
| **Separate API & Worker** | API stays responsive. Workers scale independently. |
| **Idempotency via Redis** | Handles Kafka redelivery after crashes. |

---

## Data Model

```
Redis Keys:
  likes:{userId}      SET    Users this person swiped right on
  matches:{userId}    SET    Mutual matches
  processed:{eventId} STRING Idempotency marker (24h TTL)

Kafka:
  Topic: swipes
  Key: userId (partition affinity for ordering)
  Value: SwipeEvent JSON
```

---

## API

### `POST /swipe`

Queue a swipe for async processing.

```bash
curl -X POST http://localhost:3000/swipe \
  -H "Content-Type: application/json" \
  -d '{"userId": "alice", "targetUserId": "bob", "direction": "right"}'
```

```json
{"status": "queued", "eventId": "550e8400-e29b-41d4-a716-446655440000"}
```

### `GET /users/:id/matches`

Get a user's matches.

```bash
curl http://localhost:3000/users/alice/matches
```

```json
{"userId": "alice", "matches": ["bob"]}
```

### `GET /health`

Health check. Returns 503 if Kafka/Redis are down (degraded).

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

## Matching Logic

```
On right swipe from A → B:
  1. Check idempotency (skip if processed)
  2. Add B to likes:A
  3. If A ∈ likes:B → create match (add to both matches sets)
  4. Mark processed

On left swipe:
  1. Check idempotency
  2. Mark processed (no state change)
```

---

## Project Structure

```
matchmaker/
├── docker-compose.yml          # Local dev environment
├── services/
│   ├── api/                    # REST API (Express)
│   │   └── src/
│   │       ├── index.ts        # Entry, graceful shutdown
│   │       ├── routes.ts       # Endpoints
│   │       ├── kafka.ts        # Producer
│   │       └── redis.ts        # Reader
│   └── worker/                 # Kafka consumer
│       └── src/
│           ├── index.ts        # Entry, shutdown
│           ├── consumer.ts     # Kafka consumer
│           ├── matcher.ts      # Business logic
│           └── redis.ts        # State writes
├── shared/
│   └── types.ts                # Schemas, Redis keys
└── scripts/
    └── smoke-test.sh           # E2E test
```

---

## Development

```bash
# Logs
docker compose logs -f api
docker compose logs -f worker

# Inspect Redis
docker compose exec redis redis-cli
> SMEMBERS likes:alice
> SMEMBERS matches:alice

# Inspect Kafka
docker compose exec kafka kafka-console-consumer \
  --bootstrap-server localhost:9092 \
  --topic swipes --from-beginning

# Clean slate
docker compose down -v
```

---

## Production Considerations

This is a demo. For production, you'd add:

- [ ] Multiple Kafka partitions + worker replicas
- [ ] Dead letter queue for poison messages
- [ ] Metrics (Prometheus) and alerting
- [ ] Rate limiting
- [ ] Auth (JWT, API keys)
- [ ] User service (this demo has no user registry)
- [ ] Push notifications on match

---

## License

MIT
