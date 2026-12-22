// HTTP API process entry point.
import { createServer } from 'node:http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { checkDatabase, closeDatabase } from './config/database.js';
import { closeRedis, connectRedis, pingRedis, redisCache, redisQueue } from './config/redis.js';
import { createApp } from './app.js';
import { closeQueues } from './shared/queue/queues.js';
import { registerGracefulShutdown } from './shared/utils/gracefulShutdown.js';

async function main() {
  await connectRedis(logger);

  const app = createApp({
    logger,
    corsOrigins: env.CORS_ORIGINS,
    readinessChecks: {
      database: checkDatabase,
      redisCache: () => pingRedis(redisCache),
      redisQueue: () => pingRedis(redisQueue),
    },
  });

  const server = createServer(app);
  // Must exceed the host load balancer's idle timeout to avoid dropped keep-alive requests.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  registerGracefulShutdown({
    logger,
    timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    steps: [
      {
        // Stop accepting connections and wait for in-flight requests to finish.
        name: 'http',
        run: () =>
          new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeIdleConnections();
          }),
      },
      { name: 'queues', run: closeQueues },
      { name: 'database', run: closeDatabase },
      { name: 'redis', run: closeRedis },
    ],
  });

  server.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API listening');
  });
}

main().catch((error) => {
  logger.fatal({ err: error }, 'API failed to start');
  process.exit(1);
});
