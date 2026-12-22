import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { Roles } from '../users/users.service.js';
import { failedJobsQuerySchema } from './jobs.schemas.js';
import * as jobsController from './jobs.controller.js';

/** Background-job inspection, mounted at /api/v1/admin/jobs (ADMIN only, S6-01). */
export function adminJobsRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.get('/failed', validate({ query: failedJobsQuerySchema }), jobsController.listFailedJobs);
  return router;
}
