import { z } from 'zod';
import { Roles } from './user.model.js';

export const userIdParamsSchema = z.object({
  userId: z.uuid(),
});

export const changeRoleBodySchema = z
  .object({
    role: z.enum(Object.values(Roles)),
    // The theatre whose tickets the user scans (D12): with THEATRE_STAFF, and only then.
    theatreId: z.uuid().optional(),
    // Stored in audit_logs.reason; an admin must say why (spec 12.9.7).
    reason: z.string().trim().min(3).max(500),
  })
  .superRefine(({ role, theatreId }, ctx) => {
    if ((role === Roles.THEATRE_STAFF) === Boolean(theatreId)) return;
    ctx.addIssue({
      code: 'custom',
      path: ['theatreId'],
      message: theatreId ? 'Only for THEATRE_STAFF' : 'Required for THEATRE_STAFF',
    });
  });
