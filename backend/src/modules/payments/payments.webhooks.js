// Razorpay webhooks (S7-06; spec §9, 12.4.4–12.4.5; CLAUDE.md §4.7; R8).
//
// Receive (API, must answer fast): signature over the raw body → parse → store once per event
// id in webhook_events, without the payer's personal data → enqueue its processing job after the row is committed → 2xx.
// Process (worker): one short transaction applies the payment entity in the payload to our
// payment through the same rules as verify (applyGatewayPayment), or the refund entity to our
// refund through the same rules as the refund worker (S9-04, applyRefundReport). PostgreSQL
// decides: a repeated delivery is one row (UNIQUE (gateway, event_id)), a repeated job finds the
// row finished, and payment_events and refund_events allow one row per webhook.
// Re-drive (worker, every WEBHOOK_REDRIVE_EVERY_MS): stored rows still RECEIVED or FAILED
// (enqueue lost, Redis down, processing error) are processed again, up to WEBHOOK_MAX_ATTEMPTS.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { sequelize } from '../../config/database.js';
import { logger } from '../../config/logger.js';
import { AppError, ErrorCodes } from '../../shared/errors/AppError.js';
import { getQueue, JobNames, QueueNames, webhookJobId } from '../../shared/queue/queues.js';
import { setLockTimeout, withLockRetry } from '../../shared/utils/lockRetry.js';
import { withTimeout } from '../../shared/utils/withTimeout.js';
import { PaymentEventSource, WebhookEventIdSource, WebhookEventStatus } from './payment.model.js';
import { alertPaymentMismatch } from './payments.alerts.js';
import * as paymentsRepository from './payments.repository.js';
import { announceRefundChange, applyRefundReport } from '../refunds/refunds.outcome.js';
import * as reservationsService from '../reservations/reservations.service.js';
import {
  applyGatewayPayment,
  confirmBookingOfPayment,
  logConfirmation,
} from './payments.service.js';
import * as gateway from './razorpay.gateway.js';

/** Events whose payment entity can change a payment. */
const PAYMENT_EVENTS = new Set([
  'payment.authorized',
  'payment.captured',
  'payment.failed',
  'order.paid',
]);

/**
 * Events whose refund entity can change a refund (S9-04). Its status is what counts, not the
 * event's name: refund.created may already say processed. Every other event is stored and IGNORED.
 */
const REFUND_EVENTS = new Set(['refund.created', 'refund.processed', 'refund.failed']);

// A stored row's own job normally runs within milliseconds; the re-drive leaves younger rows alone.
const REDRIVE_MIN_AGE_MS = 30000;
const REDRIVE_BATCH = 100;

export const WebhookOutcome = Object.freeze({
  PROCESSED: 'PROCESSED',
  IGNORED: 'IGNORED',
  ALREADY_DONE: 'ALREADY_DONE',
  NOT_FOUND: 'NOT_FOUND',
  BUSY: 'BUSY', // re-drive only: another worker holds the row
});

const envelopeSchema = z.object({ event: z.string().min(1).max(64) });

const paymentEntitySchema = z.object({
  id: z.string().min(1).max(64),
  order_id: z.string().min(1).max(64).nullable().optional(),
  status: z.string().min(1).max(30),
  amount: z.number().int().min(0),
  currency: z.string().length(3),
});

const refundEntitySchema = z.object({
  id: z.string().min(1).max(64),
  payment_id: z.string().min(1).max(64),
  receipt: z.string().nullable().optional(),
  status: z.string().min(1).max(30),
  amount: z.number().int().min(0),
  currency: z.string().length(3),
});

/**
 * What is stored of an entity in a webhook (S11-07, D14). Razorpay also sends the payer's email,
 * phone, card and UPI details; we use none of them, and what is not stored needs no deleting.
 */
const STORED_ENTITY_FIELDS = [
  'id',
  'entity',
  'amount',
  'currency',
  'status',
  'order_id',
  'payment_id',
  'receipt',
  'method',
  'captured',
  'amount_refunded',
  'refund_status',
  'amount_paid',
  'amount_due',
  'attempts',
  'fee',
  'tax',
  'error_code',
  'error_reason',
  'error_source',
  'error_step',
  'speed_requested',
  'speed_processed',
  'created_at',
];

/** @param {object} webhook the parsed body @returns {object} the part of it that is stored */
function withoutPersonalData({ event, contains, created_at, payload }) {
  const parts = Object.entries(payload ?? {}).map(([kind, part]) => {
    const known = STORED_ENTITY_FIELDS.filter((field) => part?.entity?.[field] !== undefined);
    return [
      kind,
      { entity: Object.fromEntries(known.map((field) => [field, part.entity[field]])) },
    ];
  });
  return { event, contains, created_at, payload: Object.fromEntries(parts) };
}

/** x-razorpay-event-id when usable, else a hash of the exact body (R8). */
function eventIdOf(rawBody, header) {
  if (
    typeof header === 'string' &&
    /^[\x21-\x7e]{1,128}$/.test(header) &&
    !header.startsWith('sha256:')
  ) {
    return { eventId: header, eventIdSource: WebhookEventIdSource.HEADER };
  }
  const hash = createHash('sha256').update(rawBody).digest('hex');
  return { eventId: `sha256:${hash}`, eventIdSource: WebhookEventIdSource.BODY_HASH };
}

/**
 * Enqueues the processing job of a committed webhook row. Best effort, bounded by
 * QUEUE_ENQUEUE_TIMEOUT_MS: the row is already stored, so the re-drive job processes it if this
 * fails (Razorpay still gets its 2xx). Never throws.
 * @param {string} webhookEventId
 */
async function enqueueWebhookProcessing(webhookEventId) {
  try {
    await withTimeout(
      getQueue(QueueNames.PAYMENT_WEBHOOKS).add(
        JobNames.PROCESS_WEBHOOK,
        { webhookEventId },
        { jobId: webhookJobId(webhookEventId) },
      ),
      env.QUEUE_ENQUEUE_TIMEOUT_MS,
      'webhook enqueue',
    );
  } catch (error) {
    logger.warn(
      { err: error, webhookEventId },
      'Could not enqueue webhook processing; the re-drive job will process it',
    );
  }
}

/**
 * Receives one Razorpay webhook (API side; S7-06).
 * - Not configured → 503 (Razorpay retries later), nothing stored.
 * - Signature (X-Razorpay-Signature = HMAC-SHA256(raw body, webhook secret)) missing or wrong →
 *   400 WEBHOOK_SIGNATURE_INVALID; nothing stored, the body is never logged.
 * - Body not JSON or without `event` → 400 INVALID_JSON / VALIDATION_ERROR (signed, so this would
 *   be a gateway change; logged without the body).
 * - Stored once per event id; a repeated delivery stores nothing. The processing job is enqueued
 *   for a new row, and again for a repeated delivery whose row is still unfinished (same job id,
 *   so BullMQ keeps one).
 * @param {{ rawBody: Buffer, signature?: string, eventIdHeader?: string }} params
 * @returns {Promise<{ duplicate: boolean }>}
 */
export async function receiveWebhook({ rawBody, signature, eventIdHeader }) {
  if (!gateway.isWebhookConfigured()) {
    throw new AppError({
      code: ErrorCodes.PAYMENT_GATEWAY_UNAVAILABLE,
      status: 503,
      message: 'Webhooks are not configured',
      retryAfterSeconds: 60,
    });
  }
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.alloc(0);
  if (!gateway.verifyWebhookSignature(body, signature)) {
    logger.warn(
      { bodyBytes: body.length, signaturePresent: typeof signature === 'string' },
      'Razorpay webhook with an invalid signature refused',
    );
    throw new AppError({
      code: ErrorCodes.WEBHOOK_SIGNATURE_INVALID,
      status: 400,
      message: 'Invalid webhook signature',
    });
  }

  let payload;
  try {
    payload = JSON.parse(body.toString('utf8'));
  } catch {
    logger.error({ bodyBytes: body.length }, 'Signed Razorpay webhook is not valid JSON');
    throw new AppError({
      code: ErrorCodes.INVALID_JSON,
      status: 400,
      message: 'Request body is not valid JSON',
    });
  }
  const envelope = envelopeSchema.safeParse(payload);
  if (!envelope.success) {
    logger.error('Signed Razorpay webhook without an event name');
    throw new AppError({
      code: ErrorCodes.VALIDATION_ERROR,
      status: 400,
      message: 'Webhook body has no event',
    });
  }

  const stored = await paymentsRepository.insertWebhookEvent({
    ...eventIdOf(body, eventIdHeader),
    eventType: envelope.data.event,
    payload: withoutPersonalData(payload),
  });
  const unfinished =
    stored.status === WebhookEventStatus.RECEIVED || stored.status === WebhookEventStatus.FAILED;
  if (unfinished) await enqueueWebhookProcessing(stored.id);
  logger.info(
    { webhookEventId: stored.id, eventType: envelope.data.event, duplicate: stored.duplicate },
    'Razorpay webhook received',
  );
  return { duplicate: stored.duplicate };
}

/**
 * The payment entity a webhook carries, mapped; undefined when it has none or it is malformed.
 */
function paymentEntityOf(payload) {
  const parsed = paymentEntitySchema.safeParse(payload?.payload?.payment?.entity);
  return parsed.success ? gateway.mapPaymentEntity(parsed.data) : undefined;
}

/**
 * Applies a refund event to our refund (S9-04). Lock order: webhook row → refund row. A refund
 * that is not ours (made by hand, or Razorpay's own of an uncaptured payment) changes nothing;
 * for one of our payments it is logged, because money went back that we did not send.
 */
async function applyRefundEvent({ webhookEventId, payload, ignore }, transaction) {
  const parsed = refundEntitySchema.safeParse(payload?.payload?.refund?.entity);
  if (!parsed.success) return ignore('no valid refund entity');
  const gatewayRefund = gateway.mapRefundEntity(parsed.data);
  const paymentId = await paymentsRepository.findIdByGatewayPayment(
    gatewayRefund.paymentId,
    transaction,
  );
  if (!paymentId) return ignore('payment not found');
  const { ours, refundId, change } = await applyRefundReport(
    { paymentId, gatewayRefund, webhookEventId },
    transaction,
  );
  if (!ours) {
    logger.warn(
      { paymentId, gatewayRefundId: gatewayRefund.refundId, webhookEventId },
      'Razorpay reports a refund of our payment that we did not send',
    );
    return ignore('refund not ours');
  }
  await paymentsRepository.finishWebhookEvent(
    webhookEventId,
    { status: WebhookEventStatus.PROCESSED },
    transaction,
  );
  return {
    result: { outcome: WebhookOutcome.PROCESSED, refundId, applied: change !== null },
    change,
  };
}

/**
 * Processes one stored webhook (worker side) in one short transaction (lock timeout + retries).
 * Lock order: webhook row → reservation row → payment row → (when confirming) show → seats. The
 * reservation comes before its payment, as in createPaymentOrder.
 * - Already PROCESSED / IGNORED → ALREADY_DONE, nothing written (duplicate job).
 * - A refund event → applyRefundEvent (S9-04).
 * - Any other event that is not about a payment, no valid payment entity, no order id, or an
 *   order that is not ours → IGNORED with a short note (nothing to change; kept for audit).
 * - Otherwise applyGatewayPayment (source WEBHOOK) → PROCESSED: captured for exactly our amount,
 *   currency and order → SUCCEEDED; failed → FAILED; mismatch or refunded →
 *   REQUIRES_RECONCILIATION; authorized → unchanged. Out-of-order or duplicate events never move
 *   a payment backwards (state machine).
 * - The payment is SUCCEEDED (by this event or an earlier report) and has no booking yet → the
 *   booking is confirmed in the same transaction (S8-02), or, when the reservation has ended, a
 *   PENDING refund is written instead (S8-04). Payment, booking or refund, seats, reservation
 *   and outbox events commit together or not at all.
 * An error rolls the transaction back, is recorded on the row (FAILED, attempts + 1) and thrown.
 * @param {string} webhookEventId
 * @param {{ skipLocked?: boolean }} [options] re-drive: skip a row another worker holds
 * @returns {Promise<{ outcome: string, paymentId?: string, applied?: boolean, eventType?: string,
 *   booking?: { outcome: string, bookingId?: string, reference?: string,
 *   refundId?: string } | null }>}
 */
export async function processWebhookEvent(webhookEventId, { skipLocked = false } = {}) {
  let mismatchAlert = null;
  let refundChange = null;
  let result;
  try {
    result = await withLockRetry(
      () =>
        sequelize.transaction(async (transaction) => {
          mismatchAlert = null; // a retried attempt starts over
          refundChange = null;
          await setLockTimeout(transaction, env.DB_LOCK_TIMEOUT_MS);
          const event = await paymentsRepository.lockWebhookEvent(webhookEventId, transaction, {
            skipLocked,
          });
          if (!event)
            return { outcome: skipLocked ? WebhookOutcome.BUSY : WebhookOutcome.NOT_FOUND };
          if (
            event.status === WebhookEventStatus.PROCESSED ||
            event.status === WebhookEventStatus.IGNORED
          ) {
            return { outcome: WebhookOutcome.ALREADY_DONE };
          }

          const ignore = async (note) => {
            await paymentsRepository.finishWebhookEvent(
              webhookEventId,
              { status: WebhookEventStatus.IGNORED, note },
              transaction,
            );
            return { outcome: WebhookOutcome.IGNORED, note };
          };
          if (REFUND_EVENTS.has(event.eventType)) {
            const applied = await applyRefundEvent(
              { webhookEventId, payload: event.payload, ignore },
              transaction,
            );
            if (!applied.result) return applied; // ignored
            refundChange = applied.change;
            return applied.result;
          }
          if (!PAYMENT_EVENTS.has(event.eventType)) return ignore('event type not handled');
          const gatewayPayment = paymentEntityOf(event.payload);
          if (!gatewayPayment) return ignore('no valid payment entity');
          if (!gatewayPayment.orderId) return ignore('payment without an order');
          const ids = await paymentsRepository.findPaymentIds(
            { gatewayOrderId: gatewayPayment.orderId },
            transaction,
          );
          if (!ids) return ignore('order not found');
          const reservation = await reservationsService.lockReservationForConfirmation(
            ids.reservationId,
            transaction,
          );
          const current = await paymentsRepository.lockPaymentById(ids.id, transaction);

          const change = await applyGatewayPayment(
            { current, gatewayPayment, source: PaymentEventSource.WEBHOOK, webhookEventId },
            transaction,
          );
          const booking = await confirmBookingOfPayment(
            { payment: change.row, reservation },
            transaction,
          );
          await paymentsRepository.finishWebhookEvent(
            webhookEventId,
            { status: WebhookEventStatus.PROCESSED },
            transaction,
          );
          mismatchAlert = change.mismatchAlert;
          return {
            outcome: WebhookOutcome.PROCESSED,
            paymentId: current.id,
            applied: change.applied,
            eventType: change.eventType,
            booking,
          };
        }),
      {
        label: 'payments:webhook',
        retries: env.DB_LOCK_RETRY_MAX,
        baseDelayMs: env.DB_LOCK_RETRY_BASE_DELAY_MS,
      },
    );
  } catch (error) {
    await paymentsRepository
      .markWebhookEventFailed(webhookEventId, String(error?.code ?? error?.message ?? error))
      .catch(() => {});
    throw error;
  }
  // After the commit.
  if (mismatchAlert) alertPaymentMismatch(mismatchAlert); // S7-07
  announceRefundChange(refundChange); // S9-04
  logConfirmation(result.paymentId, result.booking);
  return result;
}

/**
 * Re-drive (maintenance job): processes stored webhooks still RECEIVED or FAILED that are older
 * than 30 s and below WEBHOOK_MAX_ATTEMPTS, oldest first, at most 100 per run. A row another
 * worker holds is skipped; one failing row does not stop the others.
 * @returns {Promise<{ found: number, processed: number, ignored: number, failed: number,
 *   skipped: number }>}
 */
export async function redriveWebhookEvents() {
  const ids = await paymentsRepository.findWebhookEventsToRedrive({
    olderThanMs: REDRIVE_MIN_AGE_MS,
    maxAttempts: env.WEBHOOK_MAX_ATTEMPTS,
    limit: REDRIVE_BATCH,
  });
  const counts = { found: ids.length, processed: 0, ignored: 0, failed: 0, skipped: 0 };
  for (const id of ids) {
    try {
      const { outcome } = await processWebhookEvent(id, { skipLocked: true });
      if (outcome === WebhookOutcome.PROCESSED) counts.processed += 1;
      else if (outcome === WebhookOutcome.IGNORED) counts.ignored += 1;
      else counts.skipped += 1;
    } catch (error) {
      counts.failed += 1;
      logger.warn({ err: error, webhookEventId: id }, 'Webhook re-drive attempt failed');
    }
  }
  return counts;
}
