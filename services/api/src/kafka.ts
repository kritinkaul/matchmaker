/**
 * Kafka producer for publishing swipe events.
 *
 * We use a single long-lived producer connection. Messages are keyed by userId
 * to ensure all events from the same user land on the same partition, preserving
 * ordering per-user.
 */

import { Kafka, Producer, CompressionTypes } from 'kafkajs';
import { config } from './config';
import { logger } from './logger';
import { SwipeEvent, KAFKA_TOPIC } from '@matchmaker/shared';

let producer: Producer | null = null;
let isConnected = false;

export function isKafkaConnected(): boolean {
  return isConnected;
}

export async function connectKafka(): Promise<void> {
  const kafka = new Kafka({
    clientId: config.kafka.clientId,
    brokers: config.kafka.brokers,
    connectionTimeout: config.kafka.connectionTimeout,
    requestTimeout: config.kafka.requestTimeout,
    retry: {
      initialRetryTime: 300,
      retries: 10,
      maxRetryTime: 30_000,
      factor: 2,
    },
  });

  producer = kafka.producer({
    // Wait for leader acknowledgment (good balance of speed vs durability)
    // Use 'all' for maximum durability in production
    allowAutoTopicCreation: true,
  });

  // Track connection state for health checks
  producer.on('producer.connect', () => {
    isConnected = true;
    logger.info('Kafka producer connected');
  });

  producer.on('producer.disconnect', () => {
    isConnected = false;
    logger.warn('Kafka producer disconnected');
  });

  await producer.connect();

  logger.info('Kafka producer initialized', {
    brokers: config.kafka.brokers,
    topic: KAFKA_TOPIC,
  });
}

export async function disconnectKafka(): Promise<void> {
  if (producer) {
    await producer.disconnect();
    producer = null;
    isConnected = false;
    logger.info('Kafka producer shut down');
  }
}

/**
 * Publish a swipe event to Kafka.
 *
 * The message is keyed by userId so all events from the same user go to the
 * same partition. This guarantees ordering per user, which is important for
 * consistent matching logic.
 */
export async function publishSwipeEvent(event: SwipeEvent): Promise<void> {
  if (!producer) {
    throw new Error('Kafka producer not initialized — call connectKafka() first');
  }

  await producer.send({
    topic: KAFKA_TOPIC,
    compression: CompressionTypes.GZIP,
    messages: [
      {
        // Partition key: all swipes from same user go to same partition
        key: event.userId,
        value: JSON.stringify(event),
        headers: {
          'event-type': 'SwipeEvent',
          'event-id': event.eventId,
        },
      },
    ],
  });

  logger.debug('Published swipe event', {
    eventId: event.eventId,
    userId: event.userId,
    targetUserId: event.targetUserId,
    direction: event.direction,
  });
}
