import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

const PAYMENT_COLUMNS = `
  id, reservation_id AS "reservationId", booking_id AS "bookingId", gateway, gateway_order_id AS "gatewayOrderId",
  gateway_payment_id AS "gatewayPaymentId", status, subtotal_paise AS "subtotalPaise",
  fee_paise AS "feePaise", tax_paise AS "taxPaise", amount_paise AS "amountPaise", currency,
  created_at AS "createdAt", updated_at AS "updatedAt"
`;

/**
 * The reservation's open payment (CREATED or PENDING), if any; at most one exists
 * (payments_one_open_per_reservation_uq). The caller holds the reservation row lock, so no
 * other request can open one meanwhile.
 * @param {string} reservationId
 * @param {import('sequelize').Transaction} transaction
 */
export async function findOpenPaymentOfReservation(reservationId, transaction) {
  const [row] = await sequelize.query(
    `SELECT ${PAYMENT_COLUMNS} FROM payments
     WHERE reservation_id = :reservationId AND status IN ('CREATED', 'PENDING')`,
    { replacements: { reservationId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * One payment, only if its reservation belongs to the user (owner only; another user's payment
 * is not found, like an unknown id). Read-only join of reservations, the same kind as the
 * shows module's join of movies.
 * @param {string} paymentId
 * @param {string} userId
 */
export async function findPaymentOfUser(paymentId, userId) {
  const [row] = await sequelize.query(
    `SELECT ${PAYMENT_COLUMNS} FROM payments
     WHERE id = :paymentId
       AND EXISTS (SELECT 1 FROM reservations r
                   WHERE r.id = payments.reservation_id AND r.user_id = :userId)`,
    { replacements: { paymentId, userId }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * The payment and reservation ids of a gateway order, or of a payment id; nothing is locked.
 * Both never change, so the caller can then lock the reservation first and the payment second.
 * @param {{ gatewayOrderId?: string, paymentId?: string }} by one of them
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, reservationId: string } | undefined>}
 */
export async function findPaymentIds({ gatewayOrderId, paymentId }, transaction) {
  const where = paymentId
    ? 'id = :paymentId'
    : `gateway = 'RAZORPAY' AND gateway_order_id = :gatewayOrderId`;
  const [row] = await sequelize.query(
    `SELECT id, reservation_id AS "reservationId" FROM payments WHERE ${where}`,
    { replacements: { gatewayOrderId, paymentId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * The captured Razorpay payment (pay_…) of a SUCCEEDED payment; it never changes.
 * @param {string} paymentId
 * @returns {Promise<string | undefined>}
 */
export async function findGatewayPaymentId(paymentId) {
  const [row] = await sequelize.query(
    `SELECT gateway_payment_id AS "gatewayPaymentId" FROM payments
     WHERE id = :paymentId AND status = 'SUCCEEDED'`,
    { replacements: { paymentId }, type: QueryTypes.SELECT },
  );
  return row?.gatewayPaymentId;
}

/**
 * Our payment that a Razorpay payment (pay_…) was captured for (S9-04 refund webhooks).
 * @param {string} gatewayPaymentId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<string | undefined>} our payment id
 */
export async function findIdByGatewayPayment(gatewayPaymentId, transaction) {
  const [row] = await sequelize.query(
    `SELECT id FROM payments
     WHERE gateway = 'RAZORPAY' AND gateway_payment_id = :gatewayPaymentId`,
    { replacements: { gatewayPaymentId }, type: QueryTypes.SELECT, transaction },
  );
  return row?.id;
}

/**
 * @param {string} bookingId
 * @returns {Promise<string | undefined>} id of the payment linked to the booking (S9-06)
 */
export async function findIdByBooking(bookingId) {
  const [row] = await sequelize.query(`SELECT id FROM payments WHERE booking_id = :bookingId`, {
    replacements: { bookingId },
    type: QueryTypes.SELECT,
  });
  return row?.id;
}

/**
 * Who paid and for what (S10-04). Read-only join of reservations, as in findPaymentOfUser.
 * @param {string} paymentId
 * @returns {Promise<{ userId: string, showId: string, bookingId: string | null } | undefined>}
 */
export async function findPaymentContext(paymentId) {
  const [row] = await sequelize.query(
    `SELECT r.user_id AS "userId", r.show_id AS "showId", p.booking_id AS "bookingId"
     FROM payments p JOIN reservations r ON r.id = p.reservation_id
     WHERE p.id = :paymentId`,
    { replacements: { paymentId }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * Links a locked SUCCEEDED payment to the booking it paid for (R1). The database accepts only the
 * booking of the payment's own reservation, and one payment per booking.
 * @param {string} paymentId
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 */
export async function linkBooking(paymentId, bookingId, transaction) {
  await sequelize.query(
    `UPDATE payments SET booking_id = :bookingId, updated_at = now() WHERE id = :paymentId`,
    { replacements: { paymentId, bookingId }, type: QueryTypes.UPDATE, transaction },
  );
}

/**
 * Stores a webhook with a valid signature, once per (gateway, event_id) (R8). Returns the new
 * row, or for a repeated delivery the stored row's id and status (nothing written).
 * @param {{ eventId: string, eventIdSource: string, eventType: string, payload: object }} values
 * @returns {Promise<{ id: string, status: string, duplicate: boolean }>}
 */
export async function insertWebhookEvent({ eventId, eventIdSource, eventType, payload }) {
  const [inserted] = await sequelize.query(
    `INSERT INTO webhook_events (gateway, event_id, event_id_source, event_type, payload)
     VALUES ('RAZORPAY', :eventId, :eventIdSource, :eventType, CAST(:payload AS jsonb))
     ON CONFLICT (gateway, event_id) DO NOTHING
     RETURNING id, status`,
    {
      replacements: { eventId, eventIdSource, eventType, payload: JSON.stringify(payload) },
      type: QueryTypes.SELECT,
    },
  );
  if (inserted) return { ...inserted, duplicate: false };
  const [existing] = await sequelize.query(
    `SELECT id, status FROM webhook_events WHERE gateway = 'RAZORPAY' AND event_id = :eventId`,
    { replacements: { eventId }, type: QueryTypes.SELECT },
  );
  return { ...existing, duplicate: true };
}

/**
 * Locks a stored webhook FOR UPDATE; with skipLocked, a row another worker holds is not
 * returned (undefined) instead of waited for.
 * @param {string} id
 * @param {import('sequelize').Transaction} transaction
 * @param {{ skipLocked?: boolean }} [options]
 */
export async function lockWebhookEvent(id, transaction, { skipLocked = false } = {}) {
  const [row] = await sequelize.query(
    `SELECT id, event_type AS "eventType", payload, status, attempts
     FROM webhook_events WHERE id = :id FOR UPDATE${skipLocked ? ' SKIP LOCKED' : ''}`,
    { replacements: { id }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Finishes a locked webhook: PROCESSED or IGNORED (processed_at set), attempts + 1.
 * @param {string} id
 * @param {{ status: string, note?: string }} result note: short reason, no payload data.
 * @param {import('sequelize').Transaction} transaction
 */
export async function finishWebhookEvent(id, { status, note }, transaction) {
  await sequelize.query(
    `UPDATE webhook_events
     SET status = :status, processed_at = now(), attempts = attempts + 1,
         last_error = :note, updated_at = now()
     WHERE id = :id`,
    { replacements: { id, status, note: note ?? null }, type: QueryTypes.UPDATE, transaction },
  );
}

/**
 * Records a failed processing attempt (own statement, after the processing transaction rolled
 * back). Only an unfinished row is touched.
 * @param {string} id
 * @param {string} error short message, no payload data
 */
export async function markWebhookEventFailed(id, error) {
  await sequelize.query(
    `UPDATE webhook_events
     SET status = 'FAILED', attempts = attempts + 1, last_error = :error, updated_at = now()
     WHERE id = :id AND status IN ('RECEIVED', 'FAILED')`,
    { replacements: { id, error: error.slice(0, 500) }, type: QueryTypes.UPDATE },
  );
}

/**
 * Stored webhooks still to process (RECEIVED or FAILED) that are older than `olderThanMs` (their
 * own job had time to run) and below `maxAttempts`, oldest first. Uses webhook_events_unfinished_idx.
 * @param {{ olderThanMs: number, maxAttempts: number, limit: number }} params
 * @returns {Promise<string[]>} ids
 */
export async function findWebhookEventsToRedrive({ olderThanMs, maxAttempts, limit }) {
  const rows = await sequelize.query(
    `SELECT id FROM webhook_events
     WHERE status IN ('RECEIVED', 'FAILED') AND attempts < :maxAttempts
       AND created_at < now() - make_interval(secs => :olderThanSeconds)
     ORDER BY created_at
     LIMIT :limit`,
    {
      replacements: { olderThanSeconds: olderThanMs / 1000, maxAttempts, limit },
      type: QueryTypes.SELECT,
    },
  );
  return rows.map((row) => row.id);
}

/**
 * Inserts a CREATED payment. amount = subtotal + fee + tax (CHECK payments_money_chk).
 * @param {{ reservationId: string, subtotalPaise: number, feePaise: number, taxPaise: number,
 *   amountPaise: number, currency: string }} values
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertPayment(values, transaction) {
  const [row] = await sequelize.query(
    `INSERT INTO payments (reservation_id, subtotal_paise, fee_paise, tax_paise, amount_paise,
                           currency)
     VALUES (:reservationId, :subtotalPaise, :feePaise, :taxPaise, :amountPaise, :currency)
     RETURNING ${PAYMENT_COLUMNS}`,
    { replacements: values, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Locks a payment row FOR UPDATE.
 * @param {string} paymentId
 * @param {import('sequelize').Transaction} transaction
 */
export async function lockPaymentById(paymentId, transaction) {
  const [row] = await sequelize.query(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE id = :paymentId FOR UPDATE`,
    { replacements: { paymentId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Locks the payment that paid for a booking FOR UPDATE (S9-02); at most one (payments_booking_uq).
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 */
export async function lockPaymentByBooking(bookingId, transaction) {
  const [row] = await sequelize.query(
    `SELECT ${PAYMENT_COLUMNS} FROM payments WHERE booking_id = :bookingId FOR UPDATE`,
    { replacements: { bookingId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Writes a locked payment's new status and, when given, its gateway order id and captured
 * gateway payment id. The caller has checked the transition.
 * @param {string} paymentId
 * @param {{ status: string, gatewayOrderId?: string, gatewayPaymentId?: string }} changes
 * @param {import('sequelize').Transaction} transaction
 */
export async function updatePayment(
  paymentId,
  { status, gatewayOrderId, gatewayPaymentId },
  transaction,
) {
  const [row] = await sequelize.query(
    `UPDATE payments
     SET status = :status,
         gateway_order_id = COALESCE(:gatewayOrderId, gateway_order_id),
         gateway_payment_id = COALESCE(:gatewayPaymentId, gateway_payment_id),
         updated_at = now()
     WHERE id = :paymentId
     RETURNING ${PAYMENT_COLUMNS}`,
    {
      replacements: {
        paymentId,
        status,
        gatewayOrderId: gatewayOrderId ?? null,
        gatewayPaymentId: gatewayPaymentId ?? null,
      },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return row;
}

/**
 * True when this mismatch of this Razorpay payment is already in the payment's history, whoever
 * reported it: 'verify.amount_mismatch' and 'webhook.amount_mismatch' count as the same (S7-07).
 * The caller holds the payment row lock.
 * @param {{ paymentId: string, gatewayPaymentId: string, eventType: string }} params
 * @param {import('sequelize').Transaction} transaction
 */
export async function hasMismatchEvent({ paymentId, gatewayPaymentId, eventType }, transaction) {
  const [row] = await sequelize.query(
    `SELECT EXISTS (
       SELECT 1 FROM payment_events
       WHERE payment_id = :paymentId AND gateway_payment_id = :gatewayPaymentId
         AND split_part(event_type, '.', 2) = split_part(:eventType, '.', 2)
     ) AS "found"`,
    {
      replacements: { paymentId, gatewayPaymentId, eventType },
      type: QueryTypes.SELECT,
      transaction,
    },
  );
  return row.found;
}

/**
 * Appends one payment history row (append-only table; no PII in details).
 * @param {{ paymentId: string, source: string, eventType: string, fromStatus?: string | null,
 *   toStatus?: string | null, gatewayPaymentId?: string, amountPaise?: number,
 *   currency?: string, details?: object, webhookEventId?: string }} event
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertPaymentEvent(event, transaction) {
  await sequelize.query(
    `INSERT INTO payment_events (payment_id, webhook_event_id, source, event_type, from_status,
                                 to_status, gateway_payment_id, amount_paise, currency, details)
     VALUES (:paymentId, :webhookEventId, :source, :eventType, :fromStatus, :toStatus,
             :gatewayPaymentId, :amountPaise, :currency, CAST(:details AS jsonb))`,
    {
      replacements: {
        paymentId: event.paymentId,
        webhookEventId: event.webhookEventId ?? null,
        source: event.source,
        eventType: event.eventType,
        fromStatus: event.fromStatus ?? null,
        toStatus: event.toStatus ?? null,
        gatewayPaymentId: event.gatewayPaymentId ?? null,
        amountPaise: event.amountPaise ?? null,
        currency: event.currency ?? null,
        details: event.details ? JSON.stringify(event.details) : null,
      },
      type: QueryTypes.INSERT,
      transaction,
    },
  );
}

/**
 * Claims the payment most overdue for a check with Razorpay (S8-06): unresolved, and either never
 * checked and older than `afterMs`, or past its next_reconcile_at. In one statement it counts the
 * check and moves next_reconcile_at ahead (afterMs, doubled per earlier check, at most
 * maxWaitMs), so no other worker takes it meanwhile. A row someone has locked is skipped.
 * @param {{ afterMs: number, maxWaitMs: number }} params
 * @returns {Promise<{ id: string, reservationId: string, gatewayOrderId: string | null,
 *   reconcileAttempts: number } | undefined>}
 */
export async function claimPaymentToReconcile({ afterMs, maxWaitMs }) {
  const dueAt = `COALESCE(next_reconcile_at, created_at + make_interval(secs => :after))`;
  const [row] = await sequelize.query(
    `UPDATE payments
     SET next_reconcile_at = now() + make_interval(
           secs => LEAST(:after * power(2, LEAST(reconcile_attempts, 30)), :maxWait)),
         reconcile_attempts = reconcile_attempts + 1
     WHERE id = (
       SELECT id FROM payments
       WHERE status IN ('CREATED', 'PENDING', 'REQUIRES_RECONCILIATION') AND ${dueAt} <= now()
       ORDER BY ${dueAt}
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id, reservation_id AS "reservationId", gateway_order_id AS "gatewayOrderId",
               reconcile_attempts AS "reconcileAttempts"`,
    {
      replacements: { after: afterMs / 1000, maxWait: maxWaitMs / 1000 },
      type: QueryTypes.SELECT,
    },
  );
  return row;
}

/**
 * Brings the next check of an unresolved payment forward to `inMs` from now; an earlier one stays
 * (S8-07). A settled payment is left alone.
 * @param {string} paymentId
 * @param {{ inMs: number, restart?: boolean }} options restart: the wait between checks starts
 *   short again; otherwise only the last check is taken back, because it got no answer
 */
export async function scheduleReconciliation(paymentId, { inMs, restart = false }) {
  await sequelize.query(
    `UPDATE payments
     SET next_reconcile_at = LEAST(next_reconcile_at, now() + make_interval(secs => :in)),
         reconcile_attempts = CASE WHEN :restart THEN 0
                                   ELSE GREATEST(reconcile_attempts - 1, 0) END
     WHERE id = :paymentId AND status IN ('CREATED', 'PENDING', 'REQUIRES_RECONCILIATION')`,
    { replacements: { paymentId, in: inMs / 1000, restart }, type: QueryTypes.UPDATE },
  );
}

/**
 * Captured payments that got neither a booking nor a refund (S8-06): their webhook and job were
 * lost. Only those unchanged for `olderThanMs`, oldest first. Read-only look at refunds, the same
 * kind as findPaymentOfUser's look at reservations.
 * @param {{ olderThanMs: number, limit: number }} params
 * @returns {Promise<string[]>} ids
 */
export async function findUnsettledPayments({ olderThanMs, limit }) {
  const rows = await sequelize.query(
    `SELECT id FROM payments p
     WHERE status = 'SUCCEEDED' AND booking_id IS NULL
       AND updated_at < now() - make_interval(secs => :olderThanSeconds)
       AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.id)
     ORDER BY created_at
     LIMIT :limit`,
    { replacements: { olderThanSeconds: olderThanMs / 1000, limit }, type: QueryTypes.SELECT },
  );
  return rows.map((row) => row.id);
}
