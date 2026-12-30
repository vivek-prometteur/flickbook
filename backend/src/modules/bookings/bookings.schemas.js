import { z } from 'zod';

/** GET /bookings. */
export const listBookingsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

/** Path of every /bookings/:bookingId route. */
export const bookingIdParamsSchema = z.object({ bookingId: z.uuid() });
