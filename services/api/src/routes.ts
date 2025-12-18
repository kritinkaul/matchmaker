/**
 * Express routes for the MatchMaker API.
 *
 * Endpoints:
 *   POST /swipe              - Queue a swipe event
 *   GET  /users/:id/matches  - Get a user's matches
 *   GET  /health             - Health check (checks Kafka + Redis)
 */

import { Router, Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import {
  SwipeRequestSchema,
  createSwipeEvent,
  SwipeResponse,
  MatchesResponse,
  HealthResponse,
  ErrorResponse,
} from '@matchmaker/shared';
import { publishSwipeEvent, isKafkaConnected } from './kafka';
import { getMatches, isRedisConnected } from './redis';
import { logger } from './logger';

export const router = Router();

// ─────────────────────────────────────────────────────────────────────────────
// POST /swipe
// ─────────────────────────────────────────────────────────────────────────────

router.post('/swipe', async (req: Request, res: Response, next: NextFunction) => {
  try {
    // 1. Validate input
    const swipeRequest = SwipeRequestSchema.parse(req.body);

    // 2. Business rule: can't swipe on yourself
    if (swipeRequest.userId === swipeRequest.targetUserId) {
      const response: ErrorResponse = { error: 'Cannot swipe on yourself' };
      res.status(400).json(response);
      return;
    }

    // 3. Create event and publish to Kafka
    const event = createSwipeEvent(swipeRequest);
    await publishSwipeEvent(event);

    logger.info('Swipe queued', {
      eventId: event.eventId,
      userId: event.userId,
      targetUserId: event.targetUserId,
      direction: event.direction,
    });

    // 4. Return 202 Accepted — the event will be processed async
    const response: SwipeResponse = {
      status: 'queued',
      eventId: event.eventId,
    };
    res.status(202).json(response);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /users/:id/matches
// ─────────────────────────────────────────────────────────────────────────────

router.get('/users/:id/matches', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.params.id;

    if (!userId || userId.trim() === '') {
      const response: ErrorResponse = { error: 'Invalid user ID' };
      res.status(400).json(response);
      return;
    }

    const matches = await getMatches(userId);

    const response: MatchesResponse = {
      userId,
      matches,
    };
    res.json(response);
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /health
// ─────────────────────────────────────────────────────────────────────────────
//
// Health checks that actually check dependencies. Returns 200 if all deps are
// healthy, 503 if any are down. Useful for k8s readiness probes.
// ─────────────────────────────────────────────────────────────────────────────

router.get('/health', (_req: Request, res: Response) => {
  const kafkaStatus = isKafkaConnected() ? 'connected' : 'disconnected';
  const redisStatus = isRedisConnected() ? 'connected' : 'disconnected';

  const allHealthy = kafkaStatus === 'connected' && redisStatus === 'connected';

  const response: HealthResponse = {
    status: allHealthy ? 'ok' : 'degraded',
    service: 'matchmaker-api',
    timestamp: new Date().toISOString(),
    dependencies: {
      kafka: kafkaStatus,
      redis: redisStatus,
    },
  };

  // Return 503 if degraded so load balancers can route around us
  res.status(allHealthy ? 200 : 503).json(response);
});

// ─────────────────────────────────────────────────────────────────────────────
// Error Handler
// ─────────────────────────────────────────────────────────────────────────────

export function errorHandler(
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  // Handle Zod validation errors specially
  if (err instanceof ZodError) {
    logger.warn('Request validation failed', { errors: err.errors });
    const response: ErrorResponse = {
      error: 'Validation failed',
      details: err.errors.map((e) => ({
        path: e.path.join('.'),
        message: e.message,
      })),
    };
    res.status(400).json(response);
    return;
  }

  // Log unexpected errors with stack trace
  logger.error('Unhandled error', {
    error: err.message,
    stack: err.stack,
  });

  // Don't leak internal error details to clients
  const response: ErrorResponse = { error: 'Internal server error' };
  res.status(500).json(response);
}
