import { QueryTypes } from 'sequelize';
import { sequelize } from '../../config/database.js';
import { BookingSeat } from './booking.model.js';

/**
 * Inserts a CONFIRMED booking. If the reference is already taken nothing is inserted and undefined
 * is returned, so the caller can draw another one in the same transaction (S8-03). Only that
 * conflict is absorbed: a second booking for the same reservation still fails
 * (bookings_reservation_uq).
 * @param {{ reference: string, reservationId: string, userId: string, showId: string,
 *   subtotalPaise: number, feePaise: number, taxPaise: number, totalPaise: number,
 *   currency: string }} values
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, reference: string } | undefined>}
 */
export async function insertBooking(values, transaction) {
  const [row] = await sequelize.query(
    `INSERT INTO bookings (reference, reservation_id, user_id, show_id, subtotal_paise, fee_paise,
                           tax_paise, total_paise, currency)
     VALUES (:reference, :reservationId, :userId, :showId, :subtotalPaise, :feePaise, :taxPaise,
             :totalPaise, :currency)
     ON CONFLICT (reference) DO NOTHING
     RETURNING id, reference`,
    { replacements: values, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Inserts a booking's CONFIRMED seat lines in one statement. A seat already confirmed in another
 * booking is refused by booking_seats_one_confirmed_per_show_seat_uq (R2).
 * @param {Array<{ bookingId: string, showId: string, showSeatId: string, rowLabel: string,
 *   seatNumber: number, category: string, pricePaise: number }>} rows
 * @param {import('sequelize').Transaction} transaction
 */
export async function insertBookingSeats(rows, transaction) {
  await BookingSeat.bulkCreate(rows, { transaction, returning: false });
}

/**
 * One booking, only if it is the user's (another user's is not found, like an unknown id).
 * @param {string} bookingId
 * @param {string} userId
 */
export async function findBookingOfUser(bookingId, userId) {
  const [row] = await sequelize.query(
    `SELECT id, reference, show_id AS "showId", status, subtotal_paise AS "subtotalPaise",
            fee_paise AS "feePaise", tax_paise AS "taxPaise", total_paise AS "totalPaise",
            currency, created_at AS "createdAt"
     FROM bookings WHERE id = :bookingId AND user_id = :userId`,
    { replacements: { bookingId, userId }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * One page of a user's bookings, newest first, and how many there are (S11-04). Read-only joins of
 * the show, its place and movie, the payment and its refund. Uses bookings_user_created_idx.
 * @param {string} userId
 * @param {{ limit: number, offset: number }} page
 * @returns {Promise<{ rows: object[], count: number }>}
 */
export async function findBookingsOfUser(userId, { limit, offset }) {
  const [rows, [{ count }]] = await Promise.all([
    sequelize.query(
      `SELECT b.id, b.reference, b.status, b.total_paise AS "totalPaise", b.currency,
              b.created_at AS "createdAt", s.start_time AS "startTime", t.timezone,
              json_build_object('id', s.id, 'status', s.status,
                                'movie', json_build_object('id', m.id, 'title', m.title),
                                'theatre', json_build_object('id', t.id, 'name', t.name),
                                'screen', json_build_object('id', sc.id, 'name', sc.name)) AS show,
              (SELECT count(*)::int FROM booking_seats bs WHERE bs.booking_id = b.id) AS "seatCount",
              json_build_object('id', p.id, 'status', p.status) AS payment,
              CASE WHEN r.id IS NULL THEN NULL
                   ELSE json_build_object('status', r.status, 'reason', r.reason,
                                          'amountPaise', r.amount_paise) END AS refund
       FROM bookings b
       JOIN shows s ON s.id = b.show_id
       JOIN movies m ON m.id = s.movie_id
       JOIN screens sc ON sc.id = s.screen_id
       JOIN theatres t ON t.id = sc.theatre_id
       JOIN payments p ON p.booking_id = b.id
       LEFT JOIN refunds r ON r.payment_id = p.id
       WHERE b.user_id = :userId
       ORDER BY b.created_at DESC, b.id
       LIMIT :limit OFFSET :offset`,
      { replacements: { userId, limit, offset }, type: QueryTypes.SELECT },
    ),
    sequelize.query(`SELECT count(*)::int AS count FROM bookings WHERE user_id = :userId`, {
      replacements: { userId },
      type: QueryTypes.SELECT,
    }),
  ]);
  return { rows, count };
}

/**
 * One booking, whoever owns it (S10-04); not for a customer's request.
 * @param {string} bookingId
 */
export async function findBooking(bookingId) {
  const [row] = await sequelize.query(
    `SELECT id, reference, user_id AS "userId", show_id AS "showId", status,
            subtotal_paise AS "subtotalPaise", fee_paise AS "feePaise", tax_paise AS "taxPaise",
            total_paise AS "totalPaise", currency, created_at AS "createdAt"
     FROM bookings WHERE id = :bookingId`,
    { replacements: { bookingId }, type: QueryTypes.SELECT },
  );
  return row;
}

/**
 * A show's CONFIRMED bookings made before an instant (S10-06). Uses bookings_show_status_idx.
 * @param {{ showId: string, createdBefore: string }} params
 * @returns {Promise<Array<{ id: string, userId: string }>>}
 */
export function findConfirmedBookingsOfShow({ showId, createdBefore }) {
  return sequelize.query(
    `SELECT id, user_id AS "userId" FROM bookings
     WHERE show_id = :showId AND status = 'CONFIRMED'
       AND created_at < CAST(:createdBefore AS timestamptz)`,
    { replacements: { showId, createdBefore }, type: QueryTypes.SELECT },
  );
}

/**
 * A booking's seats as sold (snapshots), rows A..Z then AA.., by seat number.
 * @param {string} bookingId
 * @returns {Promise<Array<{ rowLabel: string, seatNumber: number, category: string,
 *   pricePaise: number }>>}
 */
export function findBookingSeats(bookingId) {
  return sequelize.query(
    `SELECT row_label AS "rowLabel", seat_number AS "seatNumber", category,
            price_paise AS "pricePaise"
     FROM booking_seats WHERE booking_id = :bookingId
     ORDER BY length(row_label), row_label, seat_number`,
    { replacements: { bookingId }, type: QueryTypes.SELECT },
  );
}

/**
 * Locks a booking FOR UPDATE, only if it is the user's (S9-02).
 * @param {string} bookingId
 * @param {string} userId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, reservationId: string, showId: string, status: string,
 *   subtotalPaise: number } | undefined>}
 */
export async function lockBookingOfUser(bookingId, userId, transaction) {
  const [row] = await sequelize.query(
    `SELECT id, reservation_id AS "reservationId", show_id AS "showId", status,
            subtotal_paise AS "subtotalPaise"
     FROM bookings WHERE id = :bookingId AND user_id = :userId FOR UPDATE`,
    { replacements: { bookingId, userId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Locks a booking FOR UPDATE, whoever owns it (S11-06, admin).
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 */
export async function lockBooking(bookingId, transaction) {
  const [row] = await sequelize.query(
    `SELECT id, reservation_id AS "reservationId", show_id AS "showId", status,
            subtotal_paise AS "subtotalPaise"
     FROM bookings WHERE id = :bookingId FOR UPDATE`,
    { replacements: { bookingId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Bookings still CONFIRMED on CANCELLED shows (S9-05), by id, after `afterId`. Read-only join of
 * shows for the status.
 * @param {{ afterId: string | null, limit: number }} params
 * @returns {Promise<string[]>}
 */
export async function findBookingsOfCancelledShows({ afterId, limit }) {
  const rows = await sequelize.query(
    `SELECT b.id FROM bookings b JOIN shows s ON s.id = b.show_id
     WHERE s.status = 'CANCELLED' AND b.status = 'CONFIRMED'
       AND (CAST(:afterId AS uuid) IS NULL OR b.id > CAST(:afterId AS uuid))
     ORDER BY b.id
     LIMIT :limit`,
    { replacements: { afterId, limit }, type: QueryTypes.SELECT },
  );
  return rows.map((row) => row.id);
}

/**
 * Locks a booking FOR UPDATE if it is still CONFIRMED and its show is CANCELLED (S9-05). One that
 * another transaction holds is skipped, not waited for.
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<{ id: string, reservationId: string, showId: string,
 *   status: string } | undefined>}
 */
export async function lockBookingOfCancelledShow(bookingId, transaction) {
  const [row] = await sequelize.query(
    `SELECT b.id, b.reservation_id AS "reservationId", b.show_id AS "showId", b.status
     FROM bookings b JOIN shows s ON s.id = b.show_id
     WHERE b.id = :bookingId AND b.status = 'CONFIRMED' AND s.status = 'CANCELLED'
     FOR UPDATE OF b SKIP LOCKED`,
    { replacements: { bookingId }, type: QueryTypes.SELECT, transaction },
  );
  return row;
}

/**
 * Marks a locked CONFIRMED booking and its seat lines CANCELLED. The lines keep their snapshots
 * and leave the one-confirmed-booking-per-seat index (R2), so the seats can be sold again.
 * @param {string} bookingId
 * @param {import('sequelize').Transaction} transaction
 * @returns {Promise<number>} Seat lines cancelled.
 */
export async function cancelBooking(bookingId, transaction) {
  const options = { replacements: { bookingId }, type: QueryTypes.UPDATE, transaction };
  await sequelize.query(
    `UPDATE bookings SET status = 'CANCELLED', updated_at = now()
     WHERE id = :bookingId AND status = 'CONFIRMED'`,
    options,
  );
  const [, lines] = await sequelize.query(
    `UPDATE booking_seats SET status = 'CANCELLED', updated_at = now()
     WHERE booking_id = :bookingId AND status = 'CONFIRMED'`,
    options,
  );
  return lines;
}
