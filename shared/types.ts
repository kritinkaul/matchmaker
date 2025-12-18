/**
 * Shared types and utilities for the MatchMaker system.
 *
 * This module defines the event schema, API contracts, and Redis key conventions
 * used across both the API and Worker services. Changes here affect both services,
 * so be careful with breaking changes.
 */

import { z } from 'zod';
import { v4 as uuidv4 } from 'uuid';

// ─────────────────────────────────────────────────────────────────────────────
// Domain Types
// ─────────────────────────────────────────────────────────────────────────────

export const SwipeDirection = z.enum(['left', 'right']);
export type SwipeDirection = z.infer<typeof SwipeDirection>;

/**
 * SwipeEvent is the core event in our system. It represents a single user action
 * and is published to Kafka for async processing.
 *
 * Design notes:
 * - eventId: UUID for idempotency. If the worker crashes mid-processing and Kafka
 *   redelivers the message, we use this to dedupe.
 * - ts: ISO timestamp for debugging and potential future analytics.
 * - userId: Who performed the swipe. We use this as the Kafka partition key to
 *   ensure all swipes from a user are processed in order.
 * - targetUserId: Who they swiped on.
 * - direction: 'right' = like, 'left' = pass
 */
export const SwipeEventSchema = z.object({
  eventId: z.string().uuid(),
  ts: z.string().datetime(),
  userId: z.string().min(1),
  targetUserId: z.string().min(1),
  direction: SwipeDirection,
});

export type SwipeEvent = z.infer<typeof SwipeEventSchema>;

// ─────────────────────────────────────────────────────────────────────────────
// API Contracts
// ─────────────────────────────────────────────────────────────────────────────

export const SwipeRequestSchema = z.object({
  userId: z.string().min(1, 'userId is required'),
  targetUserId: z.string().min(1, 'targetUserId is required'),
  direction: SwipeDirection,
});

export type SwipeRequest = z.infer<typeof SwipeRequestSchema>;

export interface SwipeResponse {
  status: 'queued';
  eventId: string;
}

export interface MatchesResponse {
  userId: string;
  matches: string[];
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  timestamp: string;
  dependencies: {
    kafka: 'connected' | 'disconnected';
    redis: 'connected' | 'disconnected';
  };
}

export interface ErrorResponse {
  error: string;
  details?: Array<{ path: string; message: string }>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Factory Functions
// ─────────────────────────────────────────────────────────────────────────────

export function createSwipeEvent(request: SwipeRequest): SwipeEvent {
  return {
    eventId: uuidv4(),
    ts: new Date().toISOString(),
    userId: request.userId,
    targetUserId: request.targetUserId,
    direction: request.direction,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Redis Key Conventions
// ─────────────────────────────────────────────────────────────────────────────
//
// We use a simple key naming scheme:
//   - likes:{userId}      → SET of userIds this user has swiped right on
//   - matches:{userId}    → SET of userIds this user has matched with
//   - processed:{eventId} → EXISTS check for idempotency (TTL: 24h)
//
// Why SETs for likes/matches?
//   - O(1) membership check with SISMEMBER
//   - Automatic deduplication
//   - Easy to get all members with SMEMBERS
//
// ─────────────────────────────────────────────────────────────────────────────

export const RedisKeys = {
  /** SET of userIds that `userId` has swiped right on */
  likes: (userId: string) => `likes:${userId}` as const,

  /** SET of userIds that `userId` has matched with (mutual likes) */
  matches: (userId: string) => `matches:${userId}` as const,

  /** Idempotency marker — if this key exists, we've already processed this event */
  processed: (eventId: string) => `processed:${eventId}` as const,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// Kafka Configuration
// ─────────────────────────────────────────────────────────────────────────────

export const KAFKA_TOPIC = 'swipes';

/**
 * TTL for processed event keys. After this time, if the same event is somehow
 * redelivered (shouldn't happen in normal operation), it would be processed again.
 * 24 hours is plenty of buffer.
 */
export const PROCESSED_EVENT_TTL_SECONDS = 60 * 60 * 24; // 24 hours
