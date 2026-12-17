import { z } from 'zod';
import { isLocationTimeZone } from '../../shared/utils/timezone.js';

export const theatreIdParamsSchema = z.object({
  theatreId: z.uuid(),
});

export const listTheatresQuerySchema = z.object({
  cityId: z.uuid(),
});

const theatreFields = {
  cityId: z.uuid(),
  name: z.string().trim().min(1).max(150),
  address: z.string().trim().min(1).max(500),
  timezone: z
    .string()
    .trim()
    .max(64)
    .refine(isLocationTimeZone, 'Must be an IANA time zone such as Asia/Kolkata'),
};

export const createTheatreBodySchema = z.object(theatreFields);

export const updateTheatreBodySchema = z
  .object(theatreFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Provide at least one field to change',
  });
