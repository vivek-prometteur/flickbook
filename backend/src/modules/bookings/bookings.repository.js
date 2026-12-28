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
