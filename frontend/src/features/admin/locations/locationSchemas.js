import { z } from 'zod';

// Mirror backend cities.schemas.js and theatres.schemas.js; the server also checks the timezone
// properly (canonical IANA Area/Location names only).
export const cityFormSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(100, 'At most 100 characters'),
  state: z.string().trim().min(1, 'Enter a state').max(100, 'At most 100 characters'),
});

export const theatreFormSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name').max(150, 'At most 150 characters'),
  address: z.string().trim().min(1, 'Enter an address').max(500, 'At most 500 characters'),
  timezone: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/, 'An IANA time zone such as Asia/Kolkata'),
});
