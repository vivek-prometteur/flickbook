import { z } from 'zod';
import { Certifications, Languages, MovieStatus } from './movie.model.js';

/** Largest page size; also caps page so OFFSET stays cheap (50 × 1000 = 50k rows at most). */
export const MAX_PAGE_SIZE = 50;

/**
 * GET /movies query. Query values arrive as strings; a repeated parameter arrives as an array
 * and is rejected. Unknown parameters are ignored.
 */
export const listMoviesQuerySchema = z.object({
  search: z
    .string()
    .trim()
    .max(100)
    .transform((value) => (value === '' ? undefined : value))
    .optional(),
  language: z.enum(Languages).optional(),
  // Archived movies are never public, so ARCHIVED is not a valid filter.
  status: z.enum([MovieStatus.UPCOMING, MovieStatus.ACTIVE]).optional(),
  // Only movies with a bookable show in this city (S4-08, see listPublicMovies).
  cityId: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
});

/** GET /admin/movies query: like the public list, plus ARCHIVED; no cityId. */
export const listAdminMoviesQuerySchema = listMoviesQuerySchema.omit({ cityId: true }).extend({
  status: z.enum(Object.values(MovieStatus)).optional(),
});

export const movieIdParamsSchema = z.object({
  movieId: z.uuid(),
});

/** Optional text that may be cleared: '' (after trimming) and null both store NULL. */
const clearableText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value === '' ? null : value))
    .nullable();

const movieFields = {
  title: z.string().trim().min(1).max(200),
  description: clearableText(5000),
  language: z.enum(Languages),
  durationMinutes: z.number().int().min(1).max(600),
  // Calendar date, YYYY-MM-DD; no time and no timezone.
  releaseDate: z.iso.date(),
  certification: z.enum(Certifications),
  // R13: posters are a URL in v1; https only so pages never load mixed content.
  posterUrl: z
    .url({ protocol: /^https$/, message: 'Must be an https URL' })
    .max(2048)
    .nullable(),
};

export const createMovieBodySchema = z.object({
  ...movieFields,
  description: movieFields.description.optional().default(null),
  posterUrl: movieFields.posterUrl.optional().default(null),
});

export const updateMovieBodySchema = z
  .object(movieFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Provide at least one field to change',
  });

export const archiveMovieBodySchema = z.object({
  // Stored in audit_logs.reason; archiving hides the movie from customers.
  reason: z.string().trim().min(3).max(500),
});
