/**
 * Configuration for the Worker service.
 *
 * The worker is a Kafka consumer that processes swipe events and updates
 * Redis state. It runs as a long-lived process, not triggered by HTTP.
 */

import { PROCESSED_EVENT_TTL_SECONDS } from '@matchmaker/shared';

function requireEnv(key: string, defaultValue?: string): string {
  const value = process.env[key] ?? defaultValue;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const config = {
  kafka: {
    /** Comma-separated list of Kafka broker addresses */
    brokers: requireEnv('KAFKA_BROKERS', 'localhost:9092').split(','),

    /** Consumer group ID — all workers in same group share the load */
    groupId: requireEnv('KAFKA_GROUP_ID', 'matchmaker-worker'),

    /** Client ID for this consumer (shows up in Kafka logs) */
    clientId: 'matchmaker-worker',

    /** How long to wait for initial connection */
    connectionTimeout: 10_000,

    /**
     * Session timeout: if the broker doesn't hear from us in this time,
     * it considers us dead and rebalances. Must be > heartbeatInterval.
     */
    sessionTimeout: 30_000,

    /** Heartbeat interval: how often we ping the broker */
    heartbeatInterval: 3_000,
  },

  redis: {
    /** Redis connection URL */
    url: requireEnv('REDIS_URL', 'redis://localhost:6379'),

    /** Connection timeout in ms */
    connectTimeout: 10_000,

    /** Max retries before giving up */
    maxRetries: 3,
  },

  /**
   * TTL for processed event keys. After this time, an event could
   * theoretically be reprocessed, but in practice Kafka won't redeliver
   * messages this old.
   */
  processedEventTtl: PROCESSED_EVENT_TTL_SECONDS,
} as const;

export type Config = typeof config;
