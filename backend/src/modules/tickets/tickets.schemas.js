import { z } from 'zod';

/** Any text a scanner can produce: one that is not a ticket is a 404, not a validation error. */
export const scanTicketBodySchema = z.object({ token: z.string().trim().min(1).max(1000) });
