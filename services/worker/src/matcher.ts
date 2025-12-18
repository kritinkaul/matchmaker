/**
 * Matching logic for swipe events.
 *
 * This is the core business logic of the MatchMaker system. When a user
 * swipes right on another user, we check if it's mutual. If so, it's a match!
 *
 * The algorithm:
 *   1. Check idempotency — skip if we've already processed this event
 *   2. For left swipes — just mark processed and return
 *   3. For right swipes:
 *      a. Add target to user's likes set
 *      b. Check if target has already liked user (mutual check)
 *      c. If mutual, create match for both users
 *   4. Mark event as processed
 */

import { SwipeEvent, SwipeEventSchema } from '@matchmaker/shared';
import { logger } from './logger';
import {
  isEventProcessed,
  markEventProcessed,
  addLike,
  hasLiked,
  createMatch,
} from './redis';

/**
 * Process a raw swipe event message from Kafka.
 *
 * This function is designed to be fault-tolerant:
 *   - Invalid JSON or schema violations are logged and skipped (not retried)
 *   - Duplicate events are detected via idempotency check
 *   - Redis errors will throw and cause a retry
 */
export async function processSwipeEvent(rawMessage: string): Promise<void> {
  // ─────────────────────────────────────────────────────────────────────────
  // 1. Parse and validate
  // ─────────────────────────────────────────────────────────────────────────

  let event: SwipeEvent;

  try {
    const parsed = JSON.parse(rawMessage);
    event = SwipeEventSchema.parse(parsed);
  } catch (err) {
    // Bad message — log and skip. Don't retry, it'll never work.
    logger.error('Failed to parse swipe event, skipping', {
      error: err instanceof Error ? err.message : 'Unknown error',
      rawPreview: rawMessage.substring(0, 100),
    });
    return;
  }

  const { eventId, userId, targetUserId, direction } = event;

  // ─────────────────────────────────────────────────────────────────────────
  // 2. Idempotency check
  // ─────────────────────────────────────────────────────────────────────────
  //
  // If we've already processed this event (e.g., Kafka redelivered after a
  // crash), skip it. This is crucial for correctness — without this, a
  // redelivered event could create duplicate likes or matches.
  // ─────────────────────────────────────────────────────────────────────────

  const alreadyProcessed = await isEventProcessed(eventId);

  if (alreadyProcessed) {
    logger.debug('Skipping duplicate event', { eventId });
    return;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 3. Handle left swipe (pass)
  // ─────────────────────────────────────────────────────────────────────────
  //
  // Left swipes don't affect matching state. We just mark the event as
  // processed so we don't reprocess it on redeliver.
  // ─────────────────────────────────────────────────────────────────────────

  if (direction === 'left') {
    await markEventProcessed(eventId);
    logger.debug('Processed left swipe', { eventId, userId, targetUserId });
    return;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // 4. Handle right swipe (like)
  // ─────────────────────────────────────────────────────────────────────────

  // Record the like
  await addLike(userId, targetUserId);

  // Check for mutual like — did targetUserId already like userId?
  const isMutual = await hasLiked(targetUserId, userId);

  if (isMutual) {
    // 🎉 It's a match!
    await createMatch(userId, targetUserId);

    logger.info('Match created!', {
      userA: userId,
      userB: targetUserId,
    });
  }

  // Mark event as processed
  await markEventProcessed(eventId);

  logger.debug('Processed right swipe', {
    eventId,
    userId,
    targetUserId,
    matched: isMutual,
  });
}
