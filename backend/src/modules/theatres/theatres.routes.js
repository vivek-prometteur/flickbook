import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import {
  createTheatreBodySchema,
  listTheatresQuerySchema,
  theatreIdParamsSchema,
  updateTheatreBodySchema,
} from './theatres.schemas.js';
import * as theatresController from './theatres.controller.js';

/**
 * Admin theatre management, mounted at /api/v1/admin/theatres. Bearer auth, so no CSRF check.
 * Customers find theatres through shows (S4), so there is no public theatre list yet.
 */
export function adminTheatresRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.post('/', validate({ body: createTheatreBodySchema }), theatresController.create);
  router.get('/', validate({ query: listTheatresQuerySchema }), theatresController.list);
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
