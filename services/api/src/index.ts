/**
 * MatchMaker API Service
 *
 * REST API that receives swipe requests and publishes them to Kafka for
 * async processing by the Worker service. Also serves match queries from Redis.
 *
 * Endpoints:
 *   POST /swipe              - Queue a swipe event
 *   GET  /users/:id/matches  - Get user's matches
 *   GET  /health             - Health check
 */

import express from 'express';
import { config } from './config';
import { logger } from './logger';
import { router, errorHandler } from './routes';
import { connectKafka, disconnectKafka } from './kafka';
import { connectRedis, disconnectRedis } from './redis';

async function main(): Promise<void> {
  logger.info('Starting MatchMaker API...', { port: config.port });

  // ─────────────────────────────────────────────────────────────────────────
  // Initialize dependencies
  // ─────────────────────────────────────────────────────────────────────────

  logger.info('Connecting to Kafka...');
  await connectKafka();

  logger.info('Connecting to Redis...');
  await connectRedis();

  // ─────────────────────────────────────────────────────────────────────────
  // Set up Express
  // ─────────────────────────────────────────────────────────────────────────

  const app = express();

  // Parse JSON bodies
  app.use(express.json());

  // Request logging (keep it simple, no morgan needed)
  app.use((req, _res, next) => {
    logger.debug(`${req.method} ${req.path}`);
    next();
  });

  // Mount routes
  app.use(router);

  // Error handler must be last
  app.use(errorHandler);

  // ─────────────────────────────────────────────────────────────────────────
  // Start server
  // ─────────────────────────────────────────────────────────────────────────

  const server = app.listen(config.port, () => {
    logger.info(`API server listening on port ${config.port}`);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Graceful shutdown
  // ─────────────────────────────────────────────────────────────────────────
  //
  // On SIGTERM/SIGINT:
  //   1. Stop accepting new connections
  //   2. Wait for in-flight requests to complete
  //   3. Close Kafka/Redis connections
  //   4. Exit cleanly
  //
  // This is important for zero-downtime deploys in k8s.
  // ─────────────────────────────────────────────────────────────────────────

  let isShuttingDown = false;

  async function shutdown(signal: string): Promise<void> {
    if (isShuttingDown) return; // Prevent double-shutdown
    isShuttingDown = true;

    logger.info(`Received ${signal}, starting graceful shutdown...`);

    // Stop accepting new connections
    server.close(() => {
      logger.info('HTTP server closed');
    });

    // Give in-flight requests time to complete
    await new Promise((resolve) => setTimeout(resolve, 10_000));

    // Close connections
    try {
      await disconnectKafka();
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
