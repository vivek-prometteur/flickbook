import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import {
  archiveMovieBodySchema,
  createMovieBodySchema,
  listAdminMoviesQuerySchema,
  listMoviesQuerySchema,
  movieIdParamsSchema,
  updateMovieBodySchema,
} from './movies.schemas.js';
import * as moviesController from './movies.controller.js';

/** Admin movie management, mounted at /api/v1/admin/movies. Bearer auth, so no CSRF check. */
export function adminMoviesRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.post('/', validate({ body: createMovieBodySchema }), moviesController.create);
  router.get('/', validate({ query: listAdminMoviesQuerySchema }), moviesController.listForAdmin);
  router.get('/:movieId', validate({ params: movieIdParamsSchema }), moviesController.getForAdmin);
  router.patch(
    '/:movieId',
    validate({ params: movieIdParamsSchema, body: updateMovieBodySchema }),
    moviesController.update,
  );
  router.post(
    '/:movieId/archive',
    validate({ params: movieIdParamsSchema, body: archiveMovieBodySchema }),
    moviesController.archive,
  );
  router.post(
    '/:movieId/unarchive',
    validate({ params: movieIdParamsSchema, body: archiveMovieBodySchema }),
    moviesController.unarchive,
  );
  return router;
}

/** Public movie reads, mounted at /api/v1/movies. No auth. */
export function publicMoviesRoutes() {
  const router = Router();
  router.get('/', validate({ query: listMoviesQuerySchema }), moviesController.listPublic);
  router.get('/:movieId', validate({ params: movieIdParamsSchema }), moviesController.getPublic);
  return router;
}
