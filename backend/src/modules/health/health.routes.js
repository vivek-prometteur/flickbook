import { Router } from 'express';
import { live, makeReady } from './health.controller.js';

export function healthRoutes({ readinessChecks }) {
  const router = Router();
  router.get('/live', live);
  router.get('/ready', makeReady(readinessChecks));
  return router;
}
