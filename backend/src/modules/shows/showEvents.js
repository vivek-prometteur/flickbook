// Events for customers watching a show (S10-02; spec §10.4; CLAUDE.md §4.8). Written to the outbox
// in the transaction that makes the change and sent to Socket.IO room show:{showId} after commit.
// Seat ids, statuses and the show's sequence number only: never who holds or booked a seat.
//
// Lock order: the show's sequence row comes last, after the show and its seats, and is held until
// commit. Changes to one show therefore commit one after the other from that point on, which is
// what makes the numbers gapless and in commit order.
import * as outboxService from '../outbox/outbox.service.js';
import { ShowSeatStatus } from './show.model.js';
import * as showsRepository from './shows.repository.js';

const { OutboxEventType } = outboxService;

const SEAT_EVENT_TYPES = Object.freeze({
  [ShowSeatStatus.RESERVED]: OutboxEventType.SEAT_RESERVED,
  [ShowSeatStatus.BOOKED]: OutboxEventType.SEAT_BOOKED,
  [ShowSeatStatus.AVAILABLE]: OutboxEventType.SEAT_RELEASED,
});

async function addShowEvent({ showId, eventType, payload }, transaction) {
  const version = await showsRepository.nextEventVersion(showId, transaction);
  await outboxService.addEvent(
    { aggregateType: 'show', aggregateId: showId, eventType, payload: { ...payload, version } },
    transaction,
  );
}

/**
 * Seats of one show got a new status. For several shows, call it in show id order.
 * @param {{ showId: string, seatIds: string[], status: string }} change seatIds: physical seats
 * @param {import('sequelize').Transaction} transaction
 */
export function addSeatEvent({ showId, seatIds, status }, transaction) {
  return addShowEvent(
    { showId, eventType: SEAT_EVENT_TYPES[status], payload: { showId, seatIds, status } },
    transaction,
  );
}

/** @param {{ id: string, status: string }} show @param {import('sequelize').Transaction} transaction */
export function addShowCancelledEvent({ id: showId, status }, transaction) {
  return addShowEvent(
    { showId, eventType: OutboxEventType.SHOW_CANCELLED, payload: { showId, status } },
    transaction,
  );
}
