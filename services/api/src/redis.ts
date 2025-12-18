/**
 * Redis client for the API service.
 *
 * The API only reads from Redis (to serve the /users/:id/matches endpoint).
 * All writes happen in the Worker service to maintain a clean separation.
 */

import Redis from 'ioredis';
import { config } from './config';
import { logger } from './logger';
import { RedisKeys } from '@matchmaker/shared';

let redis: Redis | null = null;
let isConnected = false;

export function isRedisConnected(): boolean {
  return isConnected;
}

export async function connectRedis(): Promise<void> {
  return new Promise((resolve, reject) => {
    redis = new Redis(config.redis.url, {
      connectTimeout: config.redis.connectTimeout,
      maxRetriesPerRequest: config.redis.maxRetries,
      retryStrategy(times) {
        // Exponential backoff, max 10 retries
        if (times > 10) {
          logger.error('Redis connection failed after 10 retries');
          return null; // Stop retrying
        }
        const delay = Math.min(times * 200, 5000);
        logger.warn(`Redis connection attempt ${times}, retrying in ${delay}ms`);
        return delay;
      },
    });

    redis.on('connect', () => {
      isConnected = true;
      logger.info('Redis connected', { url: config.redis.url.replace(/\/\/.*@/, '//<redacted>@') });
      resolve();
    });

    redis.on('error', (err) => {
      // Only log, don't crash — ioredis handles reconnection
      logger.error('Redis error', { error: err.message });
    });

    redis.on('close', () => {
      isConnected = false;
      logger.warn('Redis connection closed');
    });

    redis.on('reconnecting', () => {
      logger.info('Redis reconnecting...');
    });

    // Handle initial connection failure
    redis.once('error', reject);
  });
}

export async function disconnectRedis(): Promise<void> {
  if (redis) {
    await redis.quit();
    redis = null;
    isConnected = false;
    logger.info('Redis disconnected');
  }
}

/**
 * Get all matches for a user.
 *
 * Returns an empty array if the user has no matches or doesn't exist.
 * We don't distinguish between "user not found" and "user has no matches"
 * because we don't have a user registry — this is a demo.
 */
export async function getMatches(userId: string): Promise<string[]> {
  if (!redis) {
    throw new Error('Redis not initialized — call connectRedis() first');
  }

  const matches = await redis.smembers(RedisKeys.matches(userId));
  return matches.sort(); // Sort for consistent ordering in API responses
}
