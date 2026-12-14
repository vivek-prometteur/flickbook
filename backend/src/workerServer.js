// Background worker process entry point. Shares src/ modules with the API but serves no HTTP.
// BullMQ processors and Job Schedulers are registered here from Sprint 6 (S6-01).
import { env } from './config/env.js';
import { createLogger } from './config/logger.js';
import { checkDatabase, closeDatabase } from './config/database.js';
import { closeRedis, connectRedis } from './config/redis.js';
import { registerGracefulShutdown } from './shared/utils/gracefulShutdown.js';

const logger = createLogger({ service: 'worker' });

async function main() {
  await checkDatabase();
  await connectRedis(logger);

  // Keeps the process alive until processors are added; cleared on shutdown.
  const idle = setInterval(() => {}, 60_000);

  registerGracefulShutdown({
    logger,
    timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    steps: [
      { name: 'idle-timer', run: () => clearInterval(idle) },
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
