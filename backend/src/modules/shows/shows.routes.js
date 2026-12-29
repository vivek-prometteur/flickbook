import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import {
  cancelShowBodySchema,
  createShowBodySchema,
  listAdminShowsQuerySchema,
  listMovieShowsQuerySchema,
  movieIdParamsSchema,
  rescheduleShowBodySchema,
  showIdParamsSchema,
} from './shows.schemas.js';
import * as showsController from './shows.controller.js';

/** Admin show scheduling, mounted at /api/v1/admin/shows. Bearer auth, so no CSRF check. */
export function adminShowsRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.get('/', validate({ query: listAdminShowsQuerySchema }), showsController.listForScreen);
  router.post('/', validate({ body: createShowBodySchema }), showsController.create);
  router.patch(
    '/:showId',
    validate({ params: showIdParamsSchema, body: rescheduleShowBodySchema }),
    showsController.reschedule,
  );
  router.post(
    '/:showId/cancel',
    validate({ params: showIdParamsSchema, body: cancelShowBodySchema }),
    showsController.cancel,
  );
  return router;
}

/** Public showtimes of a movie, mounted at /api/v1/movies/:movieId/shows. No auth. */
export function publicMovieShowsRoutes() {
  const router = Router({ mergeParams: true });
  router.get(
    '/',
    validate({ params: movieIdParamsSchema, query: listMovieShowsQuerySchema }),
    showsController.listForMovie,
  );
  return router;
}

/** Public show reads, mounted at /api/v1/shows. No auth. */
export function publicShowsRoutes() {
  const router = Router();
  router.get('/:showId', validate({ params: showIdParamsSchema }), showsController.getPublic);
  router.get(
    '/:showId/seats',
    validate({ params: showIdParamsSchema }),
    showsController.getSeatMap,
  );
  return router;
}
