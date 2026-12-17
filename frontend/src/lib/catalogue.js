// Catalogue constants shared by the admin and customer UIs. They mirror the backend lists
// (movie.model.js, screen.model.js); the server re-validates every value.

/** ISO 639-1 codes the API accepts, with display names. */
export const LANGUAGES = Object.freeze([
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ta', label: 'Tamil' },
  { value: 'te', label: 'Telugu' },
  { value: 'ml', label: 'Malayalam' },
  { value: 'kn', label: 'Kannada' },
  { value: 'bn', label: 'Bengali' },
  { value: 'mr', label: 'Marathi' },
  { value: 'gu', label: 'Gujarati' },
  { value: 'pa', label: 'Punjabi' },
  { value: 'or', label: 'Odia' },
]);

export const LANGUAGE_CODES = LANGUAGES.map((language) => language.value);

/** @param {string} code */
export function languageName(code) {
  return LANGUAGES.find((language) => language.value === code)?.label ?? code;
}

/** CBFC certificates. */
export const CERTIFICATIONS = Object.freeze(['U', 'UA', 'UA 7+', 'UA 13+', 'UA 16+', 'A', 'S']);

export const MOVIE_STATUSES = Object.freeze(['UPCOMING', 'ACTIVE', 'ARCHIVED']);

export const SEAT_CATEGORIES = Object.freeze(['STANDARD', 'PREMIUM', 'RECLINER']);
