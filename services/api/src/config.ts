/**
 * Configuration for the API service.
 *
 * All config is pulled from environment variables with sensible defaults
 * for local development. In production, these should be set explicitly.
 */

function requireEnv(key: string, defaultValue?: string): string {
  const value = process.env[key] ?? defaultValue;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export const config = {
  /** Port the HTTP server listens on */
  port: parseInt(requireEnv('API_PORT', '3000'), 10),

  kafka: {
    /** Comma-separated list of Kafka broker addresses */
    brokers: requireEnv('KAFKA_BROKERS', 'localhost:9092').split(','),

    /** Client ID for this producer (shows up in Kafka logs) */
    clientId: 'matchmaker-api',

    /** Connection timeout in ms — fail fast if Kafka is down */
    connectionTimeout: 10_000,

    /** How long to wait for send acknowledgment */
    requestTimeout: 30_000,
  },

  redis: {
    /** Redis connection URL */
    url: requireEnv('REDIS_URL', 'redis://localhost:6379'),

    /** Connection timeout in ms */
    connectTimeout: 10_000,

    /** Max retries before giving up */
    maxRetries: 3,
  },
} as const;

export type Config = typeof config;
