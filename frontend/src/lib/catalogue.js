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

/** 'PREMIUM' → 'Premium'. @param {string} category */
export function seatCategoryName(category) {
  return category.charAt(0) + category.slice(1).toLowerCase();
}

const releaseDateFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/**
 * "2026-12-20" → "20 Dec 2026". A release date is a calendar date with no time zone, so it is
 * read and printed in UTC to keep the same day for every viewer.
 * @param {string} isoDate
 */
export function formatReleaseDate(isoDate) {
  return releaseDateFormat.format(new Date(`${isoDate}T00:00:00Z`));
}
