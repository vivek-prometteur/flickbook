import { z } from 'zod';
import { SeatCategories } from '../screens/screens.service.js';

/**
 * Wall-clock time in the theatre's timezone, minute precision, no offset: what the admin reads
 * on the theatre's clock ("2027-01-10T21:30"). The service resolves it with the theatre's IANA
 * zone, so the server's own timezone never matters (12.2.11).
 */
const localDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Use YYYY-MM-DDTHH:mm (theatre local time)');

/** Whole paise, > 0 (CHECK show_pricing_price_chk); the cap is the integer column's limit. */
const pricePaise = z.number().int().positive().max(2_147_483_647);

/**
 * Price per seat category, e.g. { "STANDARD": 25000, "RECLINER": 60000 }. The service requires
 * one for every category the screen sells; unknown categories are rejected here.
 */
const pricesSchema = z
  .partialRecord(z.enum(SeatCategories), pricePaise)
  .refine((prices) => Object.keys(prices).length > 0, 'Give at least one price');

export const createShowBodySchema = z.object({
  movieId: z.uuid(),
  screenId: z.uuid(),
  localStart: localDateTime,
  prices: pricesSchema,
});

export const showIdParamsSchema = z.object({ showId: z.uuid() });

/** GET /admin/shows: the shows of one screen (S4-12). */
export const listAdminShowsQuerySchema = z.object({ screenId: z.uuid() });

const version = z.number().int().positive();
const reason = z.string().trim().min(3).max(500);

/**
 * Reschedule: new theatre-local start plus the version the admin last read (optimistic check)
 * and a reason (stored in audit_logs.reason).
 */
export const rescheduleShowBodySchema = z.object({
  version,
  localStart: localDateTime,
  reason,
});

/** Cancel (S9-05): the version the admin last read and a reason, both as for a reschedule. */
export const cancelShowBodySchema = z.object({ version, reason });

export const movieIdParamsSchema = z.object({ movieId: z.uuid() });

/** GET /movies/:movieId/shows: city required; date (theatre-local) defaults to today. */
export const listMovieShowsQuerySchema = z.object({
  cityId: z.uuid(),
  date: z.iso.date().optional(),
});
