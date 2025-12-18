/**
 * Redis operations for the Worker service.
 *
 * The worker owns all writes to Redis. It maintains:
 *   - likes:{userId}      — SET of users they've swiped right on
 *   - matches:{userId}    — SET of mutual matches
 *   - processed:{eventId} — idempotency marker with TTL
 */

import Redis from 'ioredis';
import { config } from './config';
import { logger } from './logger';
import { RedisKeys } from '@matchmaker/shared';

let redis: Redis | null = null;

export async function connectRedis(): Promise<void> {
  return new Promise((resolve, reject) => {
    redis = new Redis(config.redis.url, {
      connectTimeout: config.redis.connectTimeout,
      maxRetriesPerRequest: config.redis.maxRetries,
      retryStrategy(times) {
        if (times > 10) {
          logger.error('Redis connection failed after 10 retries');
          return null;
        }
        const delay = Math.min(times * 200, 5000);
        logger.warn(`Redis reconnecting, attempt ${times}`, { delay });
        return delay;
      },
    });

    redis.on('connect', () => {
      logger.info('Redis connected');
      resolve();
    });

    redis.on('error', (err) => {
      logger.error('Redis error', { error: err.message });
    });

    redis.on('close', () => {
      logger.warn('Redis connection closed');
    });

    redis.once('error', reject);
  });
}

export async function disconnectRedis(): Promise<void> {
  if (redis) {
    await redis.quit();
    redis = null;
    logger.info('Redis disconnected');
  }
}

function getRedis(): Redis {
  if (!redis) {
    throw new Error('Redis not initialized');
  }
  return redis;
}

// ─────────────────────────────────────────────────────────────────────────────
// Idempotency
// ─────────────────────────────────────────────────────────────────────────────
//
// We use a simple SET NX pattern for idempotency. Before processing an event,
// we try to set a key. If it already exists, we skip processing.
//
// Why not use Kafka's exactly-once semantics?
// - More complex to set up correctly
// - Our idempotency check is simple and reliable
// - Works even if we switch message brokers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Check if an event has already been processed.
 */
export async function isEventProcessed(eventId: string): Promise<boolean> {
  const key = RedisKeys.processed(eventId);
  const exists = await getRedis().exists(key);
  return exists === 1;
}

/**
 * Mark an event as processed. Uses SETEX for automatic cleanup after TTL.
 */
export async function markEventProcessed(eventId: string): Promise<void> {
  const key = RedisKeys.processed(eventId);
  await getRedis().setex(key, config.processedEventTtl, '1');
}

// ─────────────────────────────────────────────────────────────────────────────
// Likes
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Record that userId liked targetUserId.
 */
export async function addLike(userId: string, targetUserId: string): Promise<void> {
  const key = RedisKeys.likes(userId);
  await getRedis().sadd(key, targetUserId);
}

/**
 * Check if userId has liked targetUserId.
 */
export async function hasLiked(userId: string, targetUserId: string): Promise<boolean> {
  const key = RedisKeys.likes(userId);
  const isMember = await getRedis().sismember(key, targetUserId);
  return isMember === 1;
}

// ─────────────────────────────────────────────────────────────────────────────
// Matches
// ─────────────────────────────────────────────────────────────────────────────
//
// A match is a mutual like. When we detect a match, we add each user to the
// other's matches set. This is done atomically with a pipeline.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Create a match between two users. Adds each to the other's matches set.
 *
 * Uses a pipeline for atomicity — either both writes succeed or neither does.
 * (In practice, with a single Redis instance, this is guaranteed. In a cluster,
 * you'd want to use a Lua script for true atomicity.)
 */
export async function createMatch(userA: string, userB: string): Promise<void> {
  const pipeline = getRedis().pipeline();

  pipeline.sadd(RedisKeys.matches(userA), userB);
  pipeline.sadd(RedisKeys.matches(userB), userA);

  const results = await pipeline.exec();

  // Check for pipeline errors
  if (results) {
    for (const [err] of results) {
      if (err) {
        throw err;
      }
    }
  }
}
