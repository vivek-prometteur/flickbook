import * as notifications from './modules/notifications/notifications.service.js';
import { OutboxEventType } from './modules/outbox/outbox.service.js';

/**
 * Who listens to which outbox event (S8-05): customers watching the show (S10-02) and customers'
 * emails (S10-04). Every subscriber is safe to call twice with the same event.
 * @param {{ broadcast: (event: object) => Promise<void> }} deps from createShowBroadcaster
 */
export function createOutboxSubscribers({ broadcast }) {
  return Object.freeze({
    [OutboxEventType.SEAT_RESERVED]: [broadcast],
    [OutboxEventType.SEAT_RELEASED]: [broadcast],
    [OutboxEventType.SEAT_BOOKED]: [broadcast],
    [OutboxEventType.SHOW_CANCELLED]: [broadcast],
    [OutboxEventType.SHOW_RESCHEDULED]: [notifications.onShowRescheduled],
    [OutboxEventType.BOOKING_CONFIRMED]: [notifications.onBookingConfirmed],
    [OutboxEventType.BOOKING_CANCELLED]: [notifications.onBookingCancelled],
    [OutboxEventType.REFUND_INITIATED]: [notifications.onRefundInitiated],
    [OutboxEventType.REFUND_COMPLETED]: [notifications.onRefundCompleted],
  });
}
