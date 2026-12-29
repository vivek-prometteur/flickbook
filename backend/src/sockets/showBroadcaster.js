import { Server } from 'socket.io';
import { createSendOnlyAdapter } from './redisAdapter.js';
import { showRoom } from './showRooms.js';

/**
 * Outbox subscriber for the seat and show events (S10-02), in the worker: sends the event to the
 * show's room on every API instance. The payload is what the outbox stored, nothing is added.
 * Rejects when Redis did not take it, so the outbox tries again. Sending one twice is harmless:
 * clients skip a version they already have.
 * @returns {(event: { eventType: string, payload: { showId: string } }) => Promise<void>}
 */
export function createShowBroadcaster() {
  const { adapter, lastPublish } = createSendOnlyAdapter();
  const io = new Server({ adapter }); // no HTTP server: it accepts no connections
  return async ({ eventType, payload }) => {
    io.to(showRoom(payload.showId)).emit(eventType, payload);
    await lastPublish();
  };
}
