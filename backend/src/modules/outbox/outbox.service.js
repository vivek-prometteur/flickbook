import * as outboxRepository from './outbox.repository.js';

/** Event types written to the outbox. The seat and show ones are the S10-02 Socket.IO names. */
export const OutboxEventType = Object.freeze({
  BOOKING_CONFIRMED: 'booking:confirmed', // { bookingId, reservationId, showId }
  BOOKING_CANCELLED: 'booking:cancelled', // { bookingId, showId, refundId, reason }
  SHOW_CANCELLED: 'show:cancelled', // { showId, status, version }
  SEAT_BOOKED: 'seat:booked', // { showId, seatIds, status }
  SEAT_RELEASED: 'seat:released', // { showId, seatIds, status }
  REFUND_INITIATED: 'refund:initiated', // { refundId, paymentId, reservationId }
  REFUND_COMPLETED: 'refund:completed', // { refundId, paymentId }
});

/**
 * Stores an event in the caller's transaction (R5, CLAUDE.md §4.8), so it exists exactly when the
 * change it describes is committed. The publisher (S8-05) dispatches it afterwards. Ids and
 * statuses only in payload, never PII.
 * @param {{ aggregateType: string, aggregateId: string, eventType: string, payload: object }} event
 * @param {import('sequelize').Transaction} transaction Required: an event is never written alone.
 */
export async function addEvent(event, transaction) {
  if (!transaction) throw new Error('Outbox events must be written in a transaction');
  await outboxRepository.insertEvent(event, transaction);
}
