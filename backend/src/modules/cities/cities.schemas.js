import { z } from 'zod';

export const cityIdParamsSchema = z.object({
  cityId: z.uuid(),
});

const cityFields = {
  name: z.string().trim().min(1).max(100),
  state: z.string().trim().min(1).max(100),
};

export const createCityBodySchema = z.object(cityFields);

export const updateCityBodySchema = z
  .object(cityFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Provide at least one field to change',
  });
