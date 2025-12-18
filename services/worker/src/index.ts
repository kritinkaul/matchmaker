/**
 * MatchMaker Worker Service
 *
 * Kafka consumer that processes swipe events and maintains match state in Redis.
 *
 * The worker is a long-running process that:
 *   1. Connects to Redis and Kafka on startup
 *   2. Consumes from the 'swipes' topic
 *   3. For each event, runs matching logic (see matcher.ts)
 *   4. Updates Redis with likes and matches
 *
 * The worker supports graceful shutdown, which is important for:
 *   - Allowing in-flight messages to complete processing
 *   - Committing Kafka offsets before exit
 *   - Clean disconnection from Redis/Kafka
 */

import { logger } from './logger';
import { connectRedis, disconnectRedis } from './redis';
import { startConsumer, stopConsumer } from './consumer';

async function main(): Promise<void> {
  logger.info('Starting MatchMaker Worker...');

  // ─────────────────────────────────────────────────────────────────────────
  // Connect to dependencies
  // ─────────────────────────────────────────────────────────────────────────

  logger.info('Connecting to Redis...');
  await connectRedis();

  logger.info('Starting Kafka consumer...');
  await startConsumer();

  logger.info('Worker is running and processing events');

  // ─────────────────────────────────────────────────────────────────────────
  // Graceful shutdown
  // ─────────────────────────────────────────────────────────────────────────
  //
  // When we receive SIGTERM (from k8s) or SIGINT (Ctrl+C):
  //   1. Stop consuming new messages
  //   2. Wait for in-flight message to complete
  //   3. Commit final offsets
  //   4. Disconnect from Redis
  //
  // The consumer.disconnect() call handles steps 1-3 for us.
  // ─────────────────────────────────────────────────────────────────────────

  let isShuttingDown = false;

  async function shutdown(signal: string): Promise<void> {
    if (isShuttingDown) return;
    isShuttingDown = true;

    logger.info(`Received ${signal}, starting graceful shutdown...`);

    try {
      await stopConsumer();
      await disconnectRedis();
    } catch (err) {
      logger.error('Error during shutdown', {
        error: err instanceof Error ? err.message : 'Unknown error',
      });
    }

    logger.info('Shutdown complete');
    process.exit(0);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Handle uncaught errors
  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { error: err.message, stack: err.stack });
    process.exit(1);
  });

  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled rejection', {
      reason: reason instanceof Error ? reason.message : String(reason),
    });
    process.exit(1);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Entry point
// ─────────────────────────────────────────────────────────────────────────────

main().catch((err) => {
  logger.error('Fatal error during startup', {
    error: err.message,
    stack: err.stack,
  });
  process.exit(1);
});
