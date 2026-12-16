import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import {
  createTheatreBodySchema,
  theatreIdParamsSchema,
  updateTheatreBodySchema,
} from './theatres.schemas.js';
import * as theatresController from './theatres.controller.js';

/**
 * Admin theatre management, mounted at /api/v1/admin/theatres. Bearer auth, so no CSRF check.
 * The public theatre list and detail arrive in S3-05.
 */
export function adminTheatresRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.post('/', validate({ body: createTheatreBodySchema }), theatresController.create);
  router.get('/:theatreId', validate({ params: theatreIdParamsSchema }), theatresController.get);
  router.patch(
    '/:theatreId',
    validate({ params: theatreIdParamsSchema, body: updateTheatreBodySchema }),
    theatresController.update,
  );
  router.delete(
    '/:theatreId',
    validate({ params: theatreIdParamsSchema }),
    theatresController.remove,
  );
  return router;
}
