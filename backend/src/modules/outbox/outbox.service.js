import * as outboxRepository from './outbox.repository.js';

/**
 * Event types written to the outbox. seat:* and show:cancelled are also the Socket.IO event names;
 * their `version` is the show's event sequence (S10-02, shows/showEvents.js), not shows.version.
 */
export const OutboxEventType = Object.freeze({
  BOOKING_CONFIRMED: 'booking:confirmed', // { bookingId, reservationId, showId }
  BOOKING_CANCELLED: 'booking:cancelled', // { bookingId, showId, refundId, reason }
  SHOW_CANCELLED: 'show:cancelled', // { showId, status, version }
  // { showId, showVersion, previousStartTime, startTime, rescheduledAt } (S10-06)
  SHOW_RESCHEDULED: 'show:rescheduled',
  SEAT_RESERVED: 'seat:reserved', // { showId, seatIds, status, version }
  SEAT_BOOKED: 'seat:booked', // { showId, seatIds, status, version }
  SEAT_RELEASED: 'seat:released', // { showId, seatIds, status, version }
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
