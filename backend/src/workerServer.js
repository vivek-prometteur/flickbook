// Background worker process entry point. Shares src/ modules with the API but serves no HTTP.
// Runs the BullMQ workers (S6-01); processors and Job Schedulers are added per Sprint 6 item.
import { env } from './config/env.js';
import { createLogger } from './config/logger.js';
import { checkDatabase, closeDatabase } from './config/database.js';
import { closeRedis, connectRedis } from './config/redis.js';
import { closeQueues, QueueNames } from './shared/queue/queues.js';
import { reservationExpiryHandlers } from './modules/reservations/reservations.jobs.js';
import { startWorkers } from './shared/queue/workers.js';
import { registerGracefulShutdown } from './shared/utils/gracefulShutdown.js';

const logger = createLogger({ service: 'worker' });

// Queue → { jobName: handler }. Maintenance handlers come with S6-04 (sweeper) and S6-05 (show
// lifecycle); until then a job there fails as "no handler".
const handlers = {
  [QueueNames.RESERVATION_EXPIRY]: reservationExpiryHandlers,
  [QueueNames.MAINTENANCE]: {},
};

async function main() {
  await checkDatabase();
  await connectRedis(logger);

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
