import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from './user.model.js';
import { changeRoleBodySchema, userIdParamsSchema } from './users.schemas.js';
import * as usersController from './users.controller.js';

/**
 * Admin user management, mounted at /api/v1/admin/users. Bearer-token auth (no cookies), so
 * no CSRF check is needed.
 */
export function adminUsersRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.patch(
    '/:userId/role',
    validate({ params: userIdParamsSchema, body: changeRoleBodySchema }),
    usersController.changeRole,
  );
  return router;
}
