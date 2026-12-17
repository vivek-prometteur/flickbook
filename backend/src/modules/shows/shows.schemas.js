import { z } from 'zod';

/**
 * Wall-clock time in the theatre's timezone, minute precision, no offset: what the admin reads
 * on the theatre's clock ("2027-01-10T21:30"). The service resolves it with the theatre's IANA
 * zone, so the server's own timezone never matters (12.2.11).
 */
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Use YYYY-MM-DDTHH:mm (theatre local time)');

export const createShowBodySchema = z.object({
  movieId: z.uuid(),
  screenId: z.uuid(),
  localStart: localDateTime,
});
