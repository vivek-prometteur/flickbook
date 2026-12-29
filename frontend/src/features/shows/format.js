// Show display helpers. The API sends localStart/localEnd already on the theatre's clock
// ('YYYY-MM-DDTHH:mm'), so times are shown as given: never converted to the viewer's zone.

/** '2026-12-20T18:05' → '18:05'. */
export function localTime(local) {
  return local.slice(11, 16);
}

const dateFormat = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** '2026-12-20T18:05' or '2026-12-20' → 'Sun, 20 Dec 2026'. Read in UTC to keep the same day. */
export function localDate(local) {
  return dateFormat.format(new Date(`${local.slice(0, 10)}T00:00:00Z`));
}

const dayFormat = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

/** '2026-12-20' → 'Sun, 20 Dec' (date buttons). Read in UTC to keep the same day. */
export function shortDate(local) {
  return dayFormat.format(new Date(`${local.slice(0, 10)}T00:00:00Z`));
}

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

/** 25000 → '₹250.00'. Integer paise from the API; only divided for display. */
export function formatPaise(paise) {
  return rupees.format(paise / 100);
}

/** UTC instant → '20 Dec 2026, 2:05 pm' on the theatre's clock. */
export function formatInstant(iso, timeZone) {
  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(iso));
}
