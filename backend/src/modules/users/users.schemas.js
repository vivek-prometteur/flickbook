import { z } from 'zod';
import { Roles } from './user.model.js';

export const userIdParamsSchema = z.object({
  userId: z.uuid(),
});

export const changeRoleBodySchema = z.object({
  role: z.enum(Object.values(Roles)),
  // Stored in audit_logs.reason; an admin must say why (spec 12.9.7).
  reason: z.string().trim().min(3).max(500),
});
