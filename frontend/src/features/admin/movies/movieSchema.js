import { z } from 'zod';
import { CERTIFICATIONS, LANGUAGE_CODES } from '@/lib/catalogue';

// Mirrors backend/src/modules/movies/movies.schemas.js. Form inputs are strings, so empty
// optional text becomes null and the duration is converted to a number.
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .transform((value) => (value === '' ? null : value));

export const movieFormSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title').max(200, 'At most 200 characters'),
  description: optionalText(5000),
  language: z.enum(LANGUAGE_CODES, 'Choose a language'),
  durationMinutes: z.coerce
    .number('Enter the duration in minutes')
    .int('Whole minutes only')
    .min(1, 'At least 1 minute')
    .max(600, 'At most 600 minutes'),
  releaseDate: z.iso.date('Choose a release date'),
  certification: z.enum(CERTIFICATIONS, 'Choose a certificate'),
  posterUrl: optionalText(2048).refine(
    (value) => value === null || /^https:\/\/\S+$/.test(value),
    'Must be an https:// URL',
  ),
});

export const emptyMovieForm = {
  title: '',
  description: '',
  language: 'en',
  durationMinutes: '',
  releaseDate: '',
  certification: 'UA',
  posterUrl: '',
};

/** API movie → form values (null text becomes ''). */
export function movieToForm(movie) {
  return {
    title: movie.title,
    description: movie.description ?? '',
    language: movie.language,
    durationMinutes: String(movie.durationMinutes),
    releaseDate: movie.releaseDate,
    certification: movie.certification,
    posterUrl: movie.posterUrl ?? '',
  };
}
