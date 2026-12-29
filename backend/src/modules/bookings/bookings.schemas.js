import { z } from 'zod';

/** GET /bookings/:bookingId path. */
export const bookingIdParamsSchema = z.object({ bookingId: z.uuid() });
