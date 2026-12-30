import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.js';
import { authorize } from '../../middleware/authorize.js';
import { Roles } from '../users/users.service.js';
import * as monitoringController from './monitoring.controller.js';

/** System numbers, mounted at /api/v1/admin/monitoring (ADMIN only, S12-05). */
export function adminMonitoringRoutes() {
  const router = Router();
  router.use(authenticate, authorize(Roles.ADMIN));
  router.get('/', monitoringController.getOverview);
  return router;
}
