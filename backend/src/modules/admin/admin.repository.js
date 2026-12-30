// Read-only queries of the admin screens (S11-05). They join the tables of several modules, as
// the listing queries of bookings and payments do; nothing is ever written here.
import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';

const select = (text, replacements) =>
  sequelize.query(text, { replacements, type: QueryTypes.SELECT });

const REFUND_JSON = `
  CASE WHEN f.id IS NULL THEN NULL
       ELSE json_build_object('id', f.id, 'status', f.status, 'reason', f.reason,
                              'amountPaise', f.amount_paise) END AS refund
`;
const USER_JSON = `json_build_object('id', u.id, 'email', u.email, 'fullName', u.full_name)`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What an admin types into the search box, matched exactly, by what it looks like, so every search
 * is one indexed lookup: an email, one of our ids, a Razorpay id, else a booking reference.
 */
function searchCondition(search) {
  if (search === undefined) return [];
  if (UUID.test(search)) return ['(b.id = :search OR p.id = :search OR u.id = :search)'];
  if (search.includes('@')) return ['u.email = lower(:search)'];
  if (search.startsWith('order_')) return ['p.gateway_order_id = :search'];
  if (search.startsWith('pay_')) return ['p.gateway_payment_id = :search'];
  if (search.startsWith('rfnd_')) return ['f.gateway_refund_id = :search'];
  return ['b.reference = upper(:search)'];
}

const whereOf = (conditions) => (conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '');

/**
 * @param {{ search?: string, status?: string, limit: number, offset: number }} params
 * @returns {Promise<{ rows: object[], count: number }>} newest first
 */
export async function findBookings({ search, status, limit, offset }) {
  const where = whereOf([...searchCondition(search), ...(status ? ['b.status = :status'] : [])]);
  const from = `
    FROM bookings b
    JOIN users u ON u.id = b.user_id
    JOIN payments p ON p.booking_id = b.id
    LEFT JOIN refunds f ON f.payment_id = p.id
    JOIN shows s ON s.id = b.show_id
    JOIN movies m ON m.id = s.movie_id
  `;
  const replacements = { search, status, limit, offset };
  const [rows, [{ count }]] = await Promise.all([
    select(
      `SELECT b.id, b.reference, b.status, b.total_paise AS "totalPaise", b.currency,
              b.created_at AS "createdAt", ${USER_JSON} AS user,
              json_build_object('id', s.id, 'status', s.status, 'startTime', s.start_time,
                                'movieTitle', m.title) AS show,
              p.id AS "paymentId", ${REFUND_JSON}
       ${from} ${where}
       ORDER BY b.created_at DESC, b.id
       LIMIT :limit OFFSET :offset`,
      replacements,
    ),
    select(`SELECT count(*)::int AS count ${from} ${where}`, replacements),
  ]);
  return { rows, count };
}

const PAYMENT_FIELDS = `
  p.id, p.status, p.amount_paise AS "amountPaise", p.currency,
  p.gateway_order_id AS "gatewayOrderId", p.gateway_payment_id AS "gatewayPaymentId",
  p.created_at AS "createdAt", p.updated_at AS "updatedAt", ${USER_JSON} AS user,
  CASE WHEN b.id IS NULL THEN NULL
       ELSE json_build_object('id', b.id, 'reference', b.reference, 'status', b.status)
  END AS booking, ${REFUND_JSON}
`;
const PAYMENT_FROM = `
  FROM payments p
  JOIN reservations r ON r.id = p.reservation_id
  JOIN users u ON u.id = r.user_id
  LEFT JOIN bookings b ON b.id = p.booking_id
  LEFT JOIN refunds f ON f.payment_id = p.id
`;

/**
 * Payments, also those that never became a booking.
 * @param {{ search?: string, status?: string, limit: number, offset: number }} params
 * @returns {Promise<{ rows: object[], count: number }>} newest first
 */
export async function findPayments({ search, status, limit, offset }) {
  const where = whereOf([...searchCondition(search), ...(status ? ['p.status = :status'] : [])]);
  const replacements = { search, status, limit, offset };
  const [rows, [{ count }]] = await Promise.all([
    select(
      `SELECT ${PAYMENT_FIELDS} ${PAYMENT_FROM} ${where}
       ORDER BY p.created_at DESC, p.id
       LIMIT :limit OFFSET :offset`,
      replacements,
    ),
    select(`SELECT count(*)::int AS count ${PAYMENT_FROM} ${where}`, replacements),
  ]);
  return { rows, count };
}

/** @param {string} paymentId */
export async function findPayment(paymentId) {
  const [row] = await select(`SELECT ${PAYMENT_FIELDS} ${PAYMENT_FROM} WHERE p.id = :paymentId`, {
    paymentId,
  });
  return row;
}

/**
 * Everything recorded about a payment and its refund, oldest first.
 * @param {string} paymentId
 */
export function findPaymentHistory(paymentId) {
  return select(
    `SELECT 'PAYMENT' AS of, source, event_type AS "eventType", from_status AS "fromStatus",
            to_status AS "toStatus", details, created_at AS at
     FROM payment_events WHERE payment_id = :paymentId
     UNION ALL
     SELECT 'REFUND', e.source, e.event_type, e.from_status, e.to_status, e.details, e.created_at
     FROM refund_events e JOIN refunds f ON f.id = e.refund_id
     WHERE f.payment_id = :paymentId
     ORDER BY at`,
    { paymentId },
  );
}

/**
 * Payments that need a person: REQUIRES_RECONCILIATION, or captured but neither booked nor
 * refunded for longer than the reconciliation job needs to fix it. Oldest first.
 * @param {{ olderThanMs: number, limit: number }} params
 * @returns {Promise<{ rows: object[], count: number }>}
 */
export async function findPaymentsToReconcile({ olderThanMs, limit }) {
  const where = `
    WHERE p.status = 'REQUIRES_RECONCILIATION'
       OR (p.status = 'SUCCEEDED' AND p.booking_id IS NULL AND f.id IS NULL
           AND p.updated_at < now() - make_interval(secs => :olderThanSeconds))
  `;
  const replacements = { olderThanSeconds: olderThanMs / 1000, limit };
  const [rows, [{ count }]] = await Promise.all([
    select(
      `SELECT ${PAYMENT_FIELDS} ${PAYMENT_FROM} ${where} ORDER BY p.created_at, p.id LIMIT :limit`,
      replacements,
    ),
    select(`SELECT count(*)::int AS count ${PAYMENT_FROM} ${where}`, replacements),
  ]);
  return { rows, count };
}

/**
 * Refunds that need a person (REQUIRES_RECONCILIATION) or that Razorpay refused last time
 * (FAILED, still retried by the worker). Oldest first.
 * @param {{ limit: number }} params
 * @returns {Promise<{ rows: object[], count: number }>}
 */
export async function findRefundsToReconcile({ limit }) {
  const where = `WHERE f.status IN ('REQUIRES_RECONCILIATION', 'FAILED')`;
  const [rows, [{ count }]] = await Promise.all([
    select(
      `SELECT f.id, f.status, f.reason, f.amount_paise AS "amountPaise", f.currency, f.attempts,
              f.gateway_refund_id AS "gatewayRefundId", f.payment_id AS "paymentId",
              p.gateway_payment_id AS "gatewayPaymentId", b.reference AS "bookingReference",
              f.created_at AS "createdAt", f.updated_at AS "updatedAt"
       FROM refunds f
       JOIN payments p ON p.id = f.payment_id
       LEFT JOIN bookings b ON b.id = p.booking_id
       ${where}
       ORDER BY f.created_at, f.id LIMIT :limit`,
      { limit },
    ),
    select(`SELECT count(*)::int AS count FROM refunds f ${where}`),
  ]);
  return { rows, count };
}
