// Background worker process entry point. Shares src/ modules with the API but serves no HTTP.
// Runs the BullMQ workers (S6-01); processors and Job Schedulers are added per Sprint 6 item.
import { env } from './config/env.js';
import { createLogger } from './config/logger.js';
import { checkDatabase, closeDatabase } from './config/database.js';
import { closeRedis, connectRedis } from './config/redis.js';
import { closeQueues, QueueNames } from './shared/queue/queues.js';
import {
  registerReservationSweeper,
  reservationExpiryHandlers,
  reservationMaintenanceHandlers,
} from './modules/reservations/reservations.jobs.js';
import {
  bookingMaintenanceHandlers,
  registerShowCancellation,
} from './modules/bookings/bookings.jobs.js';
import { registerShowLifecycle, showMaintenanceHandlers } from './modules/shows/shows.jobs.js';
import {
  paymentMaintenanceHandlers,
  paymentWebhookHandlers,
  registerPaymentReconciliation,
  registerWebhookRedrive,
} from './modules/payments/payments.jobs.js';
import { createOutboxHandlers, registerOutboxPublisher } from './modules/outbox/outbox.jobs.js';
import {
  refundHandlers,
  registerRefundProcessing,
  registerRefundReconciliation,
} from './modules/refunds/refunds.jobs.js';
import {
  notificationHandlers,
  registerNotificationSending,
} from './modules/notifications/notifications.jobs.js';
import { createOutboxSubscribers } from './outboxSubscribers.js';
import { createShowBroadcaster } from './sockets/showBroadcaster.js';
import { startWorkers } from './shared/queue/workers.js';
import { registerGracefulShutdown } from './shared/utils/gracefulShutdown.js';
import { withTimeout } from './shared/utils/withTimeout.js';

const logger = createLogger({ service: 'worker' });

// Longest the worker waits at start to register its Job Schedulers on the queue Redis.
const SCHEDULER_REGISTER_TIMEOUT_MS = 10000;

const outboxSubscribers = createOutboxSubscribers({ broadcast: createShowBroadcaster() });

// Queue → { jobName: handler }.
const handlers = {
  [QueueNames.RESERVATION_EXPIRY]: reservationExpiryHandlers,
  [QueueNames.MAINTENANCE]: {
    ...reservationMaintenanceHandlers,
    ...showMaintenanceHandlers,
    ...bookingMaintenanceHandlers,
    ...paymentMaintenanceHandlers,
  },
  [QueueNames.PAYMENT_WEBHOOKS]: paymentWebhookHandlers,
  [QueueNames.OUTBOX]: createOutboxHandlers(outboxSubscribers),
  [QueueNames.REFUNDS]: refundHandlers,
  [QueueNames.NOTIFICATIONS]: notificationHandlers,
};

async function main() {
  await checkDatabase();
  await connectRedis(logger);

  // Fail fast: a worker that cannot reach the queue Redis cannot run any job either.
  await withTimeout(
    Promise.all([
      registerReservationSweeper(),
      registerShowLifecycle(),
      registerShowCancellation(),
      registerWebhookRedrive(),
      registerPaymentReconciliation(),
      registerOutboxPublisher(),
      registerRefundProcessing(),
      registerRefundReconciliation(),
      registerNotificationSending(),
    ]),
    SCHEDULER_REGISTER_TIMEOUT_MS,
    'job scheduler registration',
  );

  const workers = startWorkers({ logger, handlers, concurrency: env.WORKER_CONCURRENCY });

  registerGracefulShutdown({
    logger,
    timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    steps: [
      // First: stop taking jobs and let running ones finish while the DB is still open.
      { name: 'workers', run: workers.close },
      { name: 'queues', run: closeQueues },
      { name: 'database', run: closeDatabase },
      { name: 'redis', run: closeRedis },
    ],
  });

  logger.info({ env: env.NODE_ENV }, 'Worker started');
}

main().catch((error) => {
  logger.fatal({ err: error }, 'Worker failed to start');
  process.exit(1);
});
