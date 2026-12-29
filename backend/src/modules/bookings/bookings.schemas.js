import { z } from 'zod';

/** Path of every /bookings/:bookingId route. */
export const bookingIdParamsSchema = z.object({ bookingId: z.uuid() });
