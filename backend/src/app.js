import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { measureRequests } from './shared/metrics/httpMetrics.js';
import { limitConcurrency } from './middleware/limitConcurrency.js';
import { requestContext } from './middleware/requestContext.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { healthRoutes } from './modules/health/health.routes.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { adminUsersRoutes } from './modules/users/users.routes.js';
import { adminMoviesRoutes, publicMoviesRoutes } from './modules/movies/movies.routes.js';
import { adminCitiesRoutes, publicCitiesRoutes } from './modules/cities/cities.routes.js';
import { adminTheatresRoutes } from './modules/theatres/theatres.routes.js';
import { adminScreensRoutes, adminTheatreScreensRoutes } from './modules/screens/screens.routes.js';
import {
  adminShowsRoutes,
  publicMovieShowsRoutes,
  publicShowsRoutes,
} from './modules/shows/shows.routes.js';
import { reservationsRoutes } from './modules/reservations/reservations.routes.js';
import { bookingsRoutes } from './modules/bookings/bookings.routes.js';
import { ticketsRoutes } from './modules/tickets/tickets.routes.js';
import {
  adminAuditLogsRoutes,
  adminBookingsRoutes,
  adminPaymentsRoutes,
  adminReconciliationRoutes,
  adminRefundsRoutes,
} from './modules/admin/admin.routes.js';
import { paymentsRoutes, paymentWebhookRoutes } from './modules/payments/payments.routes.js';
import { adminJobsRoutes } from './modules/jobs/jobs.routes.js';
import { adminMonitoringRoutes } from './modules/monitoring/monitoring.routes.js';

/**
 * Builds the Express app. Dependencies are passed in so tests can supply their own.
 * @param {object} deps
 * @param {import('pino').Logger} deps.logger
 * @param {string[]} deps.corsOrigins Allowed browser origins (e.g. https://app.<domain>).
 * @param {Record<string, () => Promise<void>>} deps.readinessChecks
 * @param {number} [deps.maxConcurrentRequests]
 */
export function createApp({
  logger,
  corsOrigins,
  readinessChecks,
  maxConcurrentRequests = env.API_MAX_CONCURRENT_REQUESTS,
}) {
  const app = express();

  app.disable('x-powered-by');
  // One proxy hop (the host's load balancer) so req.ip is the client, for rate limiting.
  app.set('trust proxy', 1);

  app.use(requestContext);
  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      serializers: {
        res: (res) => ({ statusCode: res.statusCode }),
      },
      // Health probes run every few seconds; keep them out of the logs unless they fail.
      autoLogging: { ignore: (req) => req.url.startsWith('/health/') },
      customLogLevel: (req, res, error) => {
        if (error || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
    }),
  );
  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigins,
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'X-Server-Time', 'Idempotent-Replayed'],
    }),
  );
  app.use('/api/v1', measureRequests);
  // Razorpay webhook first: it reads the raw body itself (signature over the exact bytes, S7-06).
  app.use('/api/v1/webhooks', paymentWebhookRoutes());
  // After the webhook: a payment report is stored quickly and must not be refused under load.
  app.use('/api/v1', limitConcurrency(maxConcurrentRequests));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use('/health', healthRoutes({ readinessChecks }));
  app.use('/api/v1/auth', authRoutes({ allowedOrigins: corsOrigins }));
  app.use('/api/v1/admin/users', adminUsersRoutes());
  app.use('/api/v1/admin/movies', adminMoviesRoutes());
  // Nested showtimes first, so /movies/:id/shows is owned by the shows module.
  app.use('/api/v1/movies/:movieId/shows', publicMovieShowsRoutes());
  app.use('/api/v1/movies', publicMoviesRoutes());
  app.use('/api/v1/admin/cities', adminCitiesRoutes());
  app.use('/api/v1/cities', publicCitiesRoutes());
  // Nested screen routes first, so /admin/theatres/:id/screens is not taken by the theatre router.
  app.use('/api/v1/admin/theatres/:theatreId/screens', adminTheatreScreensRoutes());
  app.use('/api/v1/admin/theatres', adminTheatresRoutes());
  app.use('/api/v1/admin/screens', adminScreensRoutes());
  app.use('/api/v1/admin/shows', adminShowsRoutes());
  app.use('/api/v1/shows', publicShowsRoutes());
  app.use('/api/v1/reservations', reservationsRoutes());
  app.use('/api/v1/payments', paymentsRoutes());
  app.use('/api/v1/bookings', bookingsRoutes());
  app.use('/api/v1/tickets', ticketsRoutes());
  app.use('/api/v1/admin/bookings', adminBookingsRoutes());
  app.use('/api/v1/admin/payments', adminPaymentsRoutes());
  app.use('/api/v1/admin/refunds', adminRefundsRoutes());
  app.use('/api/v1/admin/reconciliation', adminReconciliationRoutes());
  app.use('/api/v1/admin/audit-logs', adminAuditLogsRoutes());
  app.use('/api/v1/admin/jobs', adminJobsRoutes());
  app.use('/api/v1/admin/monitoring', adminMonitoringRoutes());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
