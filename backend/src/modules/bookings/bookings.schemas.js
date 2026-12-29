import { z } from 'zod';

/** GET /bookings/:bookingId and POST /bookings/:bookingId/cancel path. */
export const bookingIdParamsSchema = z.object({ bookingId: z.uuid() });
