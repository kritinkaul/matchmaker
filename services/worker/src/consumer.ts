/**
 * Kafka consumer for processing swipe events.
 *
 * This module handles all Kafka-specific concerns:
 *   - Connection and reconnection
 *   - Consumer group management
 *   - Message dispatching to the matcher
 *   - Error handling and logging
 *
 * We use kafkajs with at-least-once delivery semantics. Idempotency is handled
 * at the application level (in matcher.ts) via Redis.
 */

import { Kafka, Consumer, EachMessagePayload, logLevel } from 'kafkajs';
import { config } from './config';
import { logger } from './logger';
import { processSwipeEvent } from './matcher';
import { KAFKA_TOPIC } from '@matchmaker/shared';

let consumer: Consumer | null = null;

export async function startConsumer(): Promise<void> {
  const kafka = new Kafka({
    clientId: config.kafka.clientId,
    brokers: config.kafka.brokers,
    connectionTimeout: config.kafka.connectionTimeout,

    // Reduce kafkajs internal logging noise
    logLevel: logLevel.WARN,

    retry: {
      initialRetryTime: 300,
      retries: 10,
      maxRetryTime: 30_000,
      factor: 2,
    },
  });

  consumer = kafka.consumer({
    groupId: config.kafka.groupId,
    sessionTimeout: config.kafka.sessionTimeout,
    heartbeatInterval: config.kafka.heartbeatInterval,
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Connection lifecycle logging
  // ─────────────────────────────────────────────────────────────────────────

  consumer.on('consumer.connect', () => {
    logger.info('Kafka consumer connected');
  });

  consumer.on('consumer.disconnect', () => {
    logger.warn('Kafka consumer disconnected');
  });

  consumer.on('consumer.group_join', ({ payload }) => {
    logger.info('Joined consumer group', {
      groupId: payload.groupId,
      memberId: payload.memberId,
    });
  });

  consumer.on('consumer.rebalancing', () => {
    logger.info('Consumer group rebalancing...');
  });

  // ─────────────────────────────────────────────────────────────────────────
  // Connect and subscribe
  // ─────────────────────────────────────────────────────────────────────────

  await consumer.connect();

  await consumer.subscribe({
    topic: KAFKA_TOPIC,
    // Don't read from beginning — we only care about new events
    // For a real system, you'd configure this based on requirements
    fromBeginning: false,
  });

  logger.info('Subscribed to topic', { topic: KAFKA_TOPIC });

  // ─────────────────────────────────────────────────────────────────────────
  // Start consuming
  // ─────────────────────────────────────────────────────────────────────────

  await consumer.run({
    // Process messages one at a time per partition
    // For higher throughput, you could batch, but this is simpler
    eachMessage: handleMessage,
  });

  logger.info('Consumer running, waiting for messages...');
}

/**
 * Handle a single Kafka message.
 *
 * If processing fails, the error is logged but NOT rethrown. This prevents
 * a single bad message from blocking the partition. In production, you'd
 * want to send failed messages to a dead letter queue (DLQ) for investigation.
 */
async function handleMessage({ topic, partition, message }: EachMessagePayload): Promise<void> {
  const value = message.value?.toString();

  if (!value) {
    logger.warn('Received empty message', { topic, partition, offset: message.offset });
    return;
  }

  const startTime = Date.now();

  try {
    await processSwipeEvent(value);

    const durationMs = Date.now() - startTime;
    logger.debug('Message processed', {
      partition,
      offset: message.offset,
      durationMs,
    });
  } catch (err) {
    // Log but don't rethrow — we don't want to block the partition
    // In production: send to DLQ
    logger.error('Failed to process message', {
      error: err instanceof Error ? err.message : 'Unknown error',
      topic,
      partition,
      offset: message.offset,
    });
  }
}

export async function stopConsumer(): Promise<void> {
  if (consumer) {
    logger.info('Stopping Kafka consumer...');
    await consumer.disconnect();
    consumer = null;
    logger.info('Kafka consumer stopped');
  }
}
