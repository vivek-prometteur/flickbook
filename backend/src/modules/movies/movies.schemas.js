import { z } from 'zod';
import { Certifications, Languages } from './movie.model.js';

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
