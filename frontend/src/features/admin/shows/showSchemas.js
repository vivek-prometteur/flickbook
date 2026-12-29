import { z } from 'zod';

/** What an <input type="datetime-local"> gives: 'YYYY-MM-DDTHH:mm', on the theatre's clock. */
const localStart = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'Pick a date and time');

/** Rupees as typed ('250' or '250.50'); converted to whole paise before sending. */
const rupees = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,2})?$/, 'Enter an amount in rupees, e.g. 250 or 250.50')
  .refine((value) => Number(value) > 0, 'Must be more than 0');

/** '250.50' → 25050. String maths, so no floating-point rounding surprises. */
export function rupeesToPaise(value) {
  const [whole, fraction = ''] = value.trim().split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

/**
 * Schedule form: one price field per seat category the screen sells (the API needs exactly
 * those).
 * @param {string[]} categories
 */
export function createShowSchema(categories) {
  return z.object({
    movieId: z.string().min(1, 'Pick a movie'),
    localStart,
    prices: z.object(Object.fromEntries(categories.map((category) => [category, rupees]))),
  });
}

const reason = z.string().trim().min(3, 'At least 3 characters').max(500, 'At most 500 characters');

export const rescheduleShowSchema = z.object({ localStart, reason });

export const cancelShowSchema = z.object({ reason });
