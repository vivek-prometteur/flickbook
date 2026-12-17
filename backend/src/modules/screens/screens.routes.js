import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import {
  createScreenBodySchema,
  renameScreenBodySchema,
  replaceLayoutBodySchema,
  screenIdParamsSchema,
  theatreIdParamsSchema,
} from './screens.schemas.js';
import * as screensController from './screens.controller.js';

/**
 * Screens of one theatre, mounted at /api/v1/admin/theatres/:theatreId/screens.
 * mergeParams exposes :theatreId from the mount path. Bearer auth, so no CSRF check.
 */
export function adminTheatreScreensRoutes() {
  const router = Router({ mergeParams: true });
  router.use(authenticate, authorize(Roles.ADMIN));
  router.post(
    '/',
    validate({ params: theatreIdParamsSchema, body: createScreenBodySchema }),
    screensController.create,
  );
  router.get('/', validate({ params: theatreIdParamsSchema }), screensController.list);
  return router;
}

/** One screen by id, mounted at /api/v1/admin/screens. */
export function adminScreensRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.get('/:screenId', validate({ params: screenIdParamsSchema }), screensController.get);
  router.patch(
    '/:screenId',
    validate({ params: screenIdParamsSchema, body: renameScreenBodySchema }),
    screensController.rename,
  );
  router.put(
    '/:screenId/layout',
    validate({ params: screenIdParamsSchema, body: replaceLayoutBodySchema }),
    screensController.replaceLayout,
  );
  router.delete('/:screenId', validate({ params: screenIdParamsSchema }), screensController.remove);
  return router;
}
