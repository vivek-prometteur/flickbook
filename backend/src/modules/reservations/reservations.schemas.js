import { z } from 'zod';
import { env } from '../../config/env.js';

/** GET /reservations query. */
export const liveReservationsQuerySchema = z.object({ showId: z.uuid() });

/** GET / DELETE /reservations/:reservationId path. */
export const reservationIdParamsSchema = z.object({ reservationId: z.uuid() });

/**
 * POST /reservations body: the show and the physical seat ids to hold, as the seat map
 * (GET /shows/:showId/seats) gives them. At most RESERVATION_MAX_SEATS (D3) seats, checked
 * here so an oversized request never reaches the database.
 */
export const createReservationBodySchema = z.object({
  showId: z.uuid(),
  seatIds: z
    .array(z.uuid())
    .min(1, 'Pick at least one seat')
    .max(env.RESERVATION_MAX_SEATS, `Pick at most ${env.RESERVATION_MAX_SEATS} seats`)
    .refine((ids) => new Set(ids).size === ids.length, 'A seat is listed more than once'),
});
