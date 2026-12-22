import { z } from 'zod';

/**
 * POST /reservations body: the show and the physical seat ids to hold, as the seat map
 * (GET /shows/:showId/seats) gives them. The D3 per-reservation cap comes in S5-04.
 */
export const createReservationBodySchema = z.object({
  showId: z.uuid(),
  seatIds: z
    .array(z.uuid())
    .min(1, 'Pick at least one seat')
    .refine((ids) => new Set(ids).size === ids.length, 'A seat is listed more than once'),
});
