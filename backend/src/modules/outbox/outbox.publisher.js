// Outbox publisher (S8-05; R5, CLAUDE.md §4.3, §4.8; spec 12.6.12). Runs in the worker, often.
//
// One event at a time: claim → dispatch → record.
// - Claim: one short statement takes the oldest due PENDING event with SKIP LOCKED, counts the
//   attempt and pushes next_attempt_at LEASE_MS ahead. Nothing stays locked, so no transaction is
//   open during dispatch, and several workers share the work without taking the same event.
// - Dispatch: calls the event type's subscribers, bounded by DISPATCH_TIMEOUT_MS.
// - Record: PUBLISHED, or PENDING again after a backoff, or FAILED once the attempts are used up.
// A worker that dies in between leaves the event PENDING; it is due again when the lease ends.
//
// Delivery is therefore at least once: subscribers must be idempotent (event.id is the dedupe
// key). Order is oldest first but not guaranteed (retries, several workers); consumers that need
// order must carry their own version (S10-02).
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { raiseAlert } from '../../shared/alerts/alerts.js';
import { withTimeout } from '../../shared/utils/withTimeout.js';
import { OutboxEventType } from './outbox.service.js';
import * as outboxRepository from './outbox.repository.js';

const DISPATCH_TIMEOUT_MS = 3000;
// Must be well above DISPATCH_TIMEOUT_MS, or a slow event would be claimed twice.
const LEASE_MS = 30000;
const MAX_BACKOFF_MS = 600000;
// A run stops claiming after this long; the next run continues. Keeps worker shutdown quick.
const RUN_BUDGET_MS = 5000;

const KNOWN_TYPES = new Set(Object.values(OutboxEventType));

/** Value of the `alert` field: what log-based alerting matches on (delivery: S12-05). */
export const OUTBOX_FAILED_ALERT = 'OUTBOX_EVENT_FAILED';

/** Wait after failed attempt `attempts` (1, 2, …): base, doubled each time, capped. */
export function backoffMs(attempts) {
  return Math.min(env.OUTBOX_BACKOFF_MS * 2 ** (attempts - 1), MAX_BACKOFF_MS);
}

/**
 * Calls every subscriber of the event's type, one after the other. A known type without
 * subscribers has nobody to tell and counts as delivered. An unknown type fails (and retries):
 * during a deploy an old worker can meet an event only the new one knows.
 */
async function dispatch(event, subscribers) {
  if (!KNOWN_TYPES.has(event.eventType)) {
    throw new Error(`Unknown outbox event type "${event.eventType}"`);
  }
  for (const subscriber of subscribers[event.eventType] ?? []) await subscriber(event);
}

/** Records a failed attempt; FAILED (with an alert) when it was the last one. */
async function recordFailure(event, error) {
  const final = event.attempts >= env.OUTBOX_MAX_ATTEMPTS;
  const message = String(error?.message ?? error);
  const recorded = final
    ? await outboxRepository.markFailed(event, message)
    : await outboxRepository.scheduleRetry(event, {
        error: message,
        delayMs: backoffMs(event.attempts),
      });
  if (!recorded) return;
  const fields = {
    err: error,
    outboxEventId: event.id,
    eventType: event.eventType,
    attempts: event.attempts,
  };
  if (final) raiseAlert(logger, OUTBOX_FAILED_ALERT, fields, 'Outbox event given up');
  else logger.warn(fields, 'Outbox event dispatch failed; will retry');
}

/**
 * Publishes due events until none is left or RUN_BUDGET_MS has passed. One failing event never
 * stops the others; a database error does (the events stay PENDING for the next run).
 * @param {Record<string, Array<(event: { id: string, aggregateType: string, aggregateId: string,
 *   eventType: string, payload: object, createdAt: Date }) => Promise<unknown>>>} subscribers
 *   by event type
 * @returns {Promise<{ published: number, failed: number }>} failed = failed attempts
 */
export async function publishDueEvents(subscribers) {
  const counts = { published: 0, failed: 0 };
  const stopAt = Date.now() + RUN_BUDGET_MS;
  while (Date.now() < stopAt) {
    const event = await outboxRepository.claimNextEvent({ leaseMs: LEASE_MS });
    if (!event) break;
    try {
      // Only after a crash during the last attempt: do not start one more.
      if (event.attempts > env.OUTBOX_MAX_ATTEMPTS) {
        throw new Error('The worker stopped during the last attempt');
      }
      await withTimeout(dispatch(event, subscribers), DISPATCH_TIMEOUT_MS, 'outbox dispatch');
    } catch (error) {
      counts.failed += 1;
      await recordFailure(event, error);
      continue;
    }
    await outboxRepository.markPublished(event);
    counts.published += 1;
  }
  return counts;
}
