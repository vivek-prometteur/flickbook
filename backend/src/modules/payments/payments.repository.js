import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

const PAYMENT_COLUMNS = `
  id, reservation_id AS "reservationId", gateway, gateway_order_id AS "gatewayOrderId",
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
