import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import {
  cityIdParamsSchema,
  createCityBodySchema,
  updateCityBodySchema,
} from './cities.schemas.js';
import * as citiesController from './cities.controller.js';

/** Admin city management, mounted at /api/v1/admin/cities. Bearer auth, so no CSRF check. */
export function adminCitiesRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.post('/', validate({ body: createCityBodySchema }), citiesController.create);
  router.patch(
    '/:cityId',
    validate({ params: cityIdParamsSchema, body: updateCityBodySchema }),
    citiesController.update,
  );
  router.delete('/:cityId', validate({ params: cityIdParamsSchema }), citiesController.remove);
  return router;
}

/** Public city list for the city picker, mounted at /api/v1/cities. */
export function publicCitiesRoutes() {
  const router = Router();
  router.get('/', citiesController.list);
  return router;
}
